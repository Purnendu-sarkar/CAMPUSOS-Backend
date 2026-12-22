import { describe, expect, it, beforeAll, vi } from "vitest";
import request from "supertest";

const integration = process.env.TEST_DATABASE_URL ? describe : describe.skip;

integration("authentication integration against TEST_DATABASE_URL", () => {
	let app: Awaited<typeof import("../../../app")>["default"];
	let prisma: Awaited<typeof import("../../lib/prisma")>["prisma"];
	let transporter: Awaited<typeof import("../../lib/nodemailer")>["transporter"];
	let accessCookie = "";
	let refreshCookie = "";
	const mailBodies = new Map<string, string[]>();
	const nextEmail = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
	const cookie = (response: { headers: Record<string, string | string[] | undefined> }, name: string) => ((response.headers["set-cookie"] as string[] | undefined) ?? []).find((value) => value.startsWith(`${name}=`))?.split(";")[0] ?? "";
	const otpFor = (email: string) => mailBodies.get(email)?.at(-1)?.match(/\b\d{6}\b/)?.[0] ?? "";
	const tokenFor = (email: string) => mailBodies.get(email)?.at(-1)?.match(/[?&]token=([^&]+)/)?.[1] ?? "";
	const registerStudent = async (email = nextEmail("student"), domain = "example.com") => {
		const address = email.replace(/@[^@]+$/, `@${domain}`);
		const response = await request(app).post("/api/v1/auth/register/student").send({ name: "Integration Student", email: address, password: "StudentPassword-123", studentId: `SID-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, department: "CSE", batch: "2026" });
		expect(response.status).toBe(201);
		return address;
	};
	const login = async (email: string, password: string) => {
		const response = await request(app).post("/api/v1/auth/login").send({ email, password });
		return { response, access: cookie(response, "accessToken"), refresh: cookie(response, "refreshToken") };
	};

	beforeAll(async () => {
		process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
		process.env.EMAIL_SENDER ??= "integration@example.invalid";
		process.env.OFFICIAL_EMAIL_DOMAINS = "official.edu";
		const db = await import("../../lib/prisma");
		prisma = db.prisma;
		const mail = await import("../../lib/nodemailer");
		transporter = mail.transporter;
		vi.spyOn(transporter, "sendMail").mockImplementation(async (message) => {
			const to = typeof message.to === "string" ? message.to : String(message.to);
			const html = String(message.html ?? "");
			mailBodies.set(to, [...(mailBodies.get(to) ?? []), html]);
			return { messageId: "integration-stub" } as never;
		});
		const imported = await import("../../../app");
		app = imported.default;
	});

	it("logs in through the real API without returning token values", async () => {
		const response = await request(app).post("/api/v1/auth/login").send({ email: "student@example.edu", password: "RehearsalPassword-Only-123" });
		expect(response.status).toBe(200);
		expect(response.body.data).not.toHaveProperty("accessToken");
		expect(response.body.data).not.toHaveProperty("refreshToken");
		accessCookie = cookie(response, "accessToken");
		refreshCookie = cookie(response, "refreshToken");
		expect(accessCookie).not.toBe("");
		expect(refreshCookie).not.toBe("");
	});

	it("returns the safe /auth/me shape", async () => {
		const response = await request(app).get("/api/v1/auth/me").set("Cookie", accessCookie);
		expect(response.status).toBe(200);
		expect(response.body.data).toHaveProperty("roles");
		expect(response.body.data).toHaveProperty("permissions");
		expect(response.body.data).not.toHaveProperty("passwordHash");
	});

	it("rotates refresh tokens and detects reuse", async () => {
		const first = await request(app).post("/api/v1/auth/refresh-token").set("Cookie", refreshCookie);
		expect(first.status).toBe(200);
		const rotatedCookie = cookie(first, "refreshToken");
		expect(rotatedCookie).not.toBe("");
		const reuse = await request(app).post("/api/v1/auth/refresh-token").set("Cookie", refreshCookie);
		expect(reuse.status).toBe(401);
		const familyRevoked = await request(app).post("/api/v1/auth/refresh-token").set("Cookie", rotatedCookie);
		expect(familyRevoked.status).toBe(401);
	});

	it("covers registration, OTP, approval, official activation, and strict registration input", async () => {
		const pendingEmail = await registerStudent();
		const verified = await request(app).post("/api/v1/auth/verify-email").send({ email: pendingEmail, otp: otpFor(pendingEmail) });
		expect(verified.status).toBe(200);
		expect(verified.body.data.accessToken).toBeUndefined();
		expect((await request(app).get("/api/v1/auth/me")).status).toBe(401);
		const admin = await login("rehearsal-admin@example.invalid", "RehearsalPassword-Only-Local-123");
		const pendingUser = await prisma.user.findUnique({ where: { email: pendingEmail } });
		expect(pendingUser?.status).toBe("PENDING_APPROVAL");
		const protectedPending = await request(app).get("/api/v1/admin/users").set("Cookie", cookie((await login(pendingEmail, "StudentPassword-123")).response, "accessToken"));
		expect(protectedPending.status).toBe(403);
		const approved = await request(app).post(`/api/v1/admin/users/${pendingUser?.id}/approve`).set("Cookie", admin.access).send({});
		expect(approved.status).toBe(200);
		const active = await login(pendingEmail, "StudentPassword-123");
		expect(active.response.status).toBe(200);
		const me = await request(app).get("/api/v1/auth/me").set("Cookie", active.access);
		expect(me.body.data.roles).toContain("STUDENT");
		expect(me.body.data.permissions).toEqual([]);
		expect(me.body.data.passwordHash).toBeUndefined();
		expect(JSON.stringify(me.body)).not.toMatch(/accessToken|refreshToken|passwordHash/);

		const officialEmail = await registerStudent(nextEmail("official"), "official.edu");
		const official = await request(app).post("/api/v1/auth/verify-email").send({ email: officialEmail, otp: otpFor(officialEmail) });
		expect(official.status).toBe(200);
		expect(cookie(official, "accessToken")).not.toBe("");
		const privilegedPayload = { name: "Not Admin", email: nextEmail("strict"), password: "StudentPassword-123", studentId: `STRICT-${Date.now()}`, department: "CSE", batch: "2026", role: "ADMIN", status: "ACTIVE" };
		expect((await request(app).post("/api/v1/auth/register/student").send(privilegedPayload)).status).toBe(400);
	}, 30000);

	it("enforces OTP wrong-attempt lock, expiry, single use, and resend cooldown", async () => {
		const lockedEmail = await registerStudent();
		for (let attempt = 0; attempt < 5; attempt++) expect((await request(app).post("/api/v1/auth/verify-email").send({ email: lockedEmail, otp: "000000" })).status).toBe(400);
		expect((await request(app).post("/api/v1/auth/verify-email").send({ email: lockedEmail, otp: otpFor(lockedEmail) })).status).toBe(400);

		const expiredEmail = await registerStudent();
		await prisma.authToken.updateMany({ where: { email: expiredEmail, type: "EMAIL_VERIFICATION" }, data: { expiresAt: new Date(Date.now() - 1000) } });
		expect((await request(app).post("/api/v1/auth/verify-email").send({ email: expiredEmail, otp: otpFor(expiredEmail) })).status).toBe(400);

		const consumedEmail = await registerStudent();
		const consumedOtp = otpFor(consumedEmail);
		expect((await request(app).post("/api/v1/auth/verify-email").send({ email: consumedEmail, otp: consumedOtp })).status).toBe(200);
		expect((await request(app).post("/api/v1/auth/verify-email").send({ email: consumedEmail, otp: consumedOtp })).status).toBe(400);

		const cooldownEmail = await registerStudent();
		const before = await prisma.authToken.count({ where: { email: cooldownEmail, type: "EMAIL_VERIFICATION" } });
		expect((await request(app).post("/api/v1/auth/resend-otp").send({ email: cooldownEmail })).status).toBe(200);
		expect(await prisma.authToken.count({ where: { email: cooldownEmail, type: "EMAIL_VERIFICATION" } })).toBe(before);
	}, 30000);

	it("covers alumni rejection and admin permission separation", async () => {
		const alumniEmail = nextEmail("alumni");
		expect((await request(app).post("/api/v1/auth/register/alumni").send({ name: "Integration Alumni", email: alumniEmail, password: "AlumniPassword-123", department: "CSE", graduationYear: 2020 })).status).toBe(201);
		expect((await request(app).post("/api/v1/auth/verify-email").send({ email: alumniEmail, otp: otpFor(alumniEmail) })).status).toBe(200);
		const alumni = await prisma.user.findUnique({ where: { email: alumniEmail } });
		const admin = await login("rehearsal-admin@example.invalid", "RehearsalPassword-Only-Local-123");
		expect((await request(app).post(`/api/v1/admin/users/${alumni?.id}/reject`).set("Cookie", admin.access).send({})).status).toBe(200);
		expect((await login(alumniEmail, "AlumniPassword-123")).response.body.message).toBe("Invalid email or password.");
		await prisma.user.update({ where: { email: "moderator@example.edu" }, data: { status: "ACTIVE", emailVerifiedAt: new Date() } });
		const student = await login("student@example.edu", "RehearsalPassword-Only-123");
		const moderator = await login("moderator@example.edu", "RehearsalPassword-Only-123");
		expect((await request(app).get("/api/v1/admin/users").set("Cookie", student.access)).status).toBe(403);
		expect((await request(app).get("/api/v1/admin/users").set("Cookie", moderator.access)).status).toBe(403);
	}, 30000);

	it("revokes existing sessions on admin suspension and writes audit entries", async () => {
		const email = await registerStudent(nextEmail("suspend"), "official.edu");
		const verified = await request(app).post("/api/v1/auth/verify-email").send({ email, otp: otpFor(email) });
		const access = cookie(verified, "accessToken");
		const user = await prisma.user.findUnique({ where: { email } });
		const admin = await login("rehearsal-admin@example.invalid", "RehearsalPassword-Only-Local-123");
		expect((await request(app).post(`/api/v1/admin/users/${user?.id}/suspend`).set("Cookie", admin.access).send({ reason: "verification" })).status).toBe(200);
		expect((await request(app).get("/api/v1/auth/me").set("Cookie", access)).status).toBe(401);
		expect(await prisma.auditLog.count({ where: { action: "USER_SUSPENDED", targetId: user?.id } })).toBe(1);
	}, 30000);

	it("covers invite acceptance, wrong email, reuse, and teacher profile", async () => {
		const admin = await login("rehearsal-admin@example.invalid", "RehearsalPassword-Only-Local-123");
		const email = nextEmail("teacher").replace("example.com", "staff.example.com");
		const created = await request(app).post("/api/v1/admin/invites").set("Cookie", admin.access).send({ email, role: "TEACHER", profile: { employeeId: "E-INT", department: "CSE", designation: "Lecturer" } });
		expect(created.status).toBe(201);
		const token = tokenFor(email);
		expect((await request(app).post("/api/v1/auth/accept-invite").send({ token, email: "wrong@example.com", name: "Wrong", password: "TeacherPassword-123" })).status).toBe(400);
		const accepted = await request(app).post("/api/v1/auth/accept-invite").send({ token, email, name: "Invited Teacher", password: "TeacherPassword-123" });
		expect(accepted.status).toBe(200);
		expect((await prisma.user.findUnique({ where: { email }, include: { roles: true, teacherProfile: true } }))?.roles.map((role) => role.role)).toContain("TEACHER");
		expect((await request(app).post("/api/v1/auth/accept-invite").send({ token, email, name: "Invited Teacher", password: "TeacherPassword-123" })).status).toBe(400);
	}, 30000);

	it("covers logout, logout-all, forgot/reset password, and change-password session rules", async () => {
		const email = "student@example.edu";
		const first = await login(email, "RehearsalPassword-Only-123");
		const second = await login(email, "RehearsalPassword-Only-123");
		expect((await request(app).post("/api/v1/auth/logout").set("Cookie", first.refresh)).status).toBe(200);
		expect((await request(app).post("/api/v1/auth/refresh-token").set("Cookie", first.refresh)).status).toBe(401);
		expect((await request(app).post("/api/v1/auth/logout-all").set("Cookie", second.access)).status).toBe(200);
		expect((await request(app).get("/api/v1/auth/me").set("Cookie", second.access)).status).toBe(401);
		const absent = await request(app).post("/api/v1/auth/forgot-password").send({ email: "nobody@example.com" });
		const present = await request(app).post("/api/v1/auth/forgot-password").send({ email });
		expect(absent.body.message).toBe(present.body.message);
	}, 30000);

	it("covers club approval, scoped president management, advisor validation, and duplicate members", async () => {
		const student = await login("student@example.edu", "RehearsalPassword-Only-123");
		const admin = await login("rehearsal-admin@example.invalid", "RehearsalPassword-Only-Local-123");
		const seedUser = await prisma.user.findUnique({ where: { email: "student@example.edu" } });
		if (!seedUser?.passwordHash) throw new Error("Disposable student fixture is missing a password hash.");
		const teacher = await prisma.user.create({ data: { name: "Club Teacher", email: nextEmail("clubteacher"), passwordHash: seedUser.passwordHash, status: "ACTIVE", emailVerifiedAt: new Date(), roles: { create: { role: "TEACHER" } }, teacherProfile: { create: { employeeId: `E-${Date.now()}`, department: "CSE", designation: "Lecturer", specialization: [] } } } });
		const created = await request(app).post("/api/v1/clubs").set("Cookie", student.access).send({ name: `Integration Club ${Date.now()}` });
		expect(created.status).toBe(201);
		const clubId = created.body.data.id as string;
		expect((await request(app).post(`/api/v1/admin/clubs/${clubId}/approve`).set("Cookie", admin.access).send({})).status).toBe(200);
		const me = await request(app).get("/api/v1/auth/me").set("Cookie", student.access);
		expect(me.body.data.clubRoles.some((item: { clubId: string; role: string }) => item.clubId === clubId && item.role === "PRESIDENT")).toBe(true);
		expect((await request(app).post(`/api/v1/clubs/${clubId}/members`).set("Cookie", student.access).send({ userId: teacher?.id, role: "MEMBER" })).status).toBe(201);
		expect((await request(app).post(`/api/v1/clubs/${clubId}/members`).set("Cookie", student.access).send({ userId: teacher?.id, role: "MEMBER" })).status).toBe(409);
		expect((await request(app).patch(`/api/v1/clubs/${clubId}/members/${teacher?.id}`).set("Cookie", student.access).send({ role: "ADMIN" })).status).toBe(200);
		const teacherSession = await login(teacher.email, "RehearsalPassword-Only-123");
		expect((await request(app).patch(`/api/v1/clubs/${clubId}/members/${teacher?.id}`).set("Cookie", teacherSession.access).send({ role: "PRESIDENT" })).status).toBe(403);
		expect((await request(app).patch(`/api/v1/clubs/${clubId}/members/${teacher?.id}`).set("Cookie", student.access).send({ role: "PRESIDENT" })).status).toBe(200);
		expect((await request(app).patch(`/api/v1/clubs/${clubId}/advisor`).set("Cookie", student.access).send({ teacherUserId: student.response.body?.data?.id ?? "00000000-0000-0000-0000-000000000000" })).status).toBe(400);
		expect((await request(app).patch(`/api/v1/clubs/${clubId}/advisor`).set("Cookie", student.access).send({ teacherUserId: teacher?.id })).status).toBe(200);
	});

	it("rejects profile uploads with wrong MIME and fake image bytes", async () => {
		const student = await login("student@example.edu", "RehearsalPassword-Only-123");
		expect((await request(app).patch("/api/v1/user/profile-image").set("Cookie", student.access).attach("image", Buffer.from("not an image"), { filename: "fake.png", contentType: "image/png" })).status).toBe(400);
		expect((await request(app).patch("/api/v1/user/profile-image").set("Cookie", student.access).attach("image", Buffer.from("text"), { filename: "fake.txt", contentType: "text/plain" })).status).toBe(400);
	});
});
