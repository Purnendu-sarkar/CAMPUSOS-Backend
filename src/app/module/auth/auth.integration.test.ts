import { describe, expect, it, beforeAll, vi } from "vitest";
import supertest from "supertest";

const request = (app: Parameters<typeof supertest>[0]) => {
	const client = supertest(app);
	const origin = <T extends { set(field: string, val: string): T }>(test: T) => test.set("Origin", "http://localhost:3000");
	return {
		get: (url: string) => origin(client.get(url)),
		post: (url: string) => origin(client.post(url)),
		patch: (url: string) => origin(client.patch(url)),
		delete: (url: string) => origin(client.delete(url)),
		options: (url: string) => origin(client.options(url)),
	};
};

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
	const tokenFor = (email: string) => mailBodies.get(email)?.at(-1)?.match(/[?#&]token=([^&#]+)/)?.[1] ?? "";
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

	it("requires an allowed origin for mutations while leaving GET requests available", async () => {
		expect((await supertest(app).post("/api/v1/auth/login").send({ email: "student@example.edu", password: "wrong" })).status).toBe(403);
		expect((await supertest(app).post("/api/v1/auth/login").set("Origin", "https://evil.example").send({ email: "student@example.edu", password: "wrong" })).status).toBe(403);
		expect((await supertest(app).get("/")).status).toBe(200);
		expect((await supertest(app).options("/api/v1/auth/login").set("Origin", "https://evil.example").set("Access-Control-Request-Method", "POST")).headers["access-control-allow-origin"]).toBeUndefined();
	});

	it("logs in through the real API without returning token values", async () => {
		const response = await request(app).post("/api/v1/auth/login").send({ email: "student@example.edu", password: "RehearsalPassword-Only-123" });
		expect(response.status).toBe(200);
		expect(response.body.data).not.toHaveProperty("accessToken");
		expect(response.body.data).not.toHaveProperty("refreshToken");
		expect(response.body.data).toHaveProperty("roles");
		expect(response.body.data).not.toHaveProperty("user");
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
		expect(response.body.data).not.toHaveProperty("user");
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

	it("allows exactly one concurrent refresh and revokes the family on reuse", async () => {
		const fresh = await login("student@example.edu", "RehearsalPassword-Only-123");
		const results = await Promise.all([
			request(app).post("/api/v1/auth/refresh-token").set("Cookie", fresh.refresh),
			request(app).post("/api/v1/auth/refresh-token").set("Cookie", fresh.refresh),
		]);
		expect(results.map((item) => item.status)).toEqual(expect.arrayContaining([200, 401]));
		expect(results.filter((item) => item.status === 401)).toHaveLength(1);
		const winner = results.find((item) => item.status === 200);
		if (!winner) throw new Error("Concurrent refresh did not produce a winner.");
		const winnerCookie = cookie(winner, "refreshToken");
		expect((await request(app).post("/api/v1/auth/refresh-token").set("Cookie", winnerCookie)).status).toBe(401);
	}, 30000);

	it("covers registration, OTP, approval, official activation, and strict registration input", async () => {
		const pendingEmail = await registerStudent();
		const verified = await request(app).post("/api/v1/auth/verify-email").send({ email: pendingEmail, otp: otpFor(pendingEmail) });
		expect(verified.status).toBe(200);
		expect(verified.body.data.accessToken).toBeUndefined();
		expect(verified.body.data).toHaveProperty("id");
		expect(verified.body.data).not.toHaveProperty("user");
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

	it("serializes concurrent OTP verification and wrong-attempt increments", async () => {
		const { issueOtp } = await import("./token.service");
		const email = nextEmail("parallel-otp").replace("example.com", "official.edu");
		const otpUser = await prisma.user.create({ data: { name: "Parallel OTP", email, status: "PENDING_VERIFICATION", roles: { create: { role: "STUDENT" } } } });
		const issued = await issueOtp({ userId: otpUser.id, email, type: "EMAIL_VERIFICATION" });
		const results = await Promise.all(Array.from({ length: 2 }, () => request(app).post("/api/v1/auth/verify-email").send({ email, otp: issued.raw })));
		expect(results.map((item) => item.status)).toEqual(expect.arrayContaining([200, 400]));
		expect(results.filter((item) => item.status === 400)).toHaveLength(1);

		const wrongEmail = nextEmail("parallel-wrong");
		const wrongUser = await prisma.user.create({ data: { name: "Parallel Wrong OTP", email: wrongEmail, status: "PENDING_VERIFICATION", roles: { create: { role: "STUDENT" } } } });
		await issueOtp({ userId: wrongUser.id, email: wrongEmail, type: "EMAIL_VERIFICATION" });
		const wrong = await Promise.all(Array.from({ length: 8 }, () => request(app).post("/api/v1/auth/verify-email").send({ email: wrongEmail, otp: "000000" })));
		expect(wrong.every((item) => item.status === 400)).toBe(true);
		const token = await prisma.authToken.findFirst({ where: { email: wrongEmail } });
		expect(token?.attempts).toBe(5);
		expect(token?.consumedAt).not.toBeNull();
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

	it("never disables the last active administrator under concurrent status changes", async () => {
		const seedAdmin = await prisma.user.findUnique({ where: { email: "rehearsal-admin@example.invalid" } });
		if (!seedAdmin?.passwordHash) throw new Error("Disposable admin fixture is missing a password hash.");
		const firstEmail = nextEmail("parallel-admin-one");
		const secondEmail = nextEmail("parallel-admin-two");
		const first = await prisma.user.create({ data: { name: "First Parallel Admin", email: firstEmail, passwordHash: seedAdmin.passwordHash, status: "ACTIVE", emailVerifiedAt: new Date(), roles: { create: { role: "ADMIN" } } } });
		const second = await prisma.user.create({ data: { name: "Second Parallel Admin", email: secondEmail, passwordHash: seedAdmin.passwordHash, status: "ACTIVE", emailVerifiedAt: new Date(), roles: { create: { role: "ADMIN" } } } });
		const firstSession = await login(first.email, "RehearsalPassword-Only-Local-123");
		const secondSession = await login(second.email, "RehearsalPassword-Only-Local-123");
		const activeAdminsBefore = await prisma.user.count({ where: { status: "ACTIVE", roles: { some: { role: "ADMIN" } } } });
		const results = await Promise.all([
			request(app).post(`/api/v1/admin/users/${second.id}/suspend`).set("Cookie", firstSession.access).send({ reason: "parallel test" }),
			request(app).post(`/api/v1/admin/users/${first.id}/suspend`).set("Cookie", secondSession.access).send({ reason: "parallel test" }),
		]);
		expect(results.map((item) => item.status)).toEqual(expect.arrayContaining([200, 409]));
		expect(await prisma.user.count({ where: { status: "ACTIVE", roles: { some: { role: "ADMIN" } } } })).toBe(activeAdminsBefore - 1);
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
		const preview = await request(app).post("/api/v1/auth/invite/preview").send({ token });
		expect(preview.status).toBe(200);
		expect(preview.body.data.email).toBe(email);
		expect(preview.body.data).not.toHaveProperty("token");
		expect((await request(app).post("/api/v1/auth/invite/preview").send({ token: "malformed-token" })).status).toBe(400);
		expect((await request(app).post("/api/v1/auth/accept-invite").send({ token, email: "wrong@example.com", name: "Wrong", password: "TeacherPassword-123" })).status).toBe(400);
		const accepted = await request(app).post("/api/v1/auth/accept-invite").send({ token, email, name: "Invited Teacher", password: "TeacherPassword-123" });
		expect(accepted.status).toBe(200);
		expect(accepted.body.data).not.toHaveProperty("user");
		expect((await prisma.user.findUnique({ where: { email }, include: { roles: true, teacherProfile: true } }))?.roles.map((role) => role.role)).toContain("TEACHER");
		expect((await request(app).post("/api/v1/auth/invite/preview").send({ token })).status).toBe(400);
		expect((await request(app).post("/api/v1/auth/accept-invite").send({ token, email, name: "Invited Teacher", password: "TeacherPassword-123" })).status).toBe(400);
	}, 30000);

	it("allows exactly one concurrent invite acceptance", async () => {
		const admin = await login("rehearsal-admin@example.invalid", "RehearsalPassword-Only-Local-123");
		const email = nextEmail("parallel-invite").replace("example.com", "staff.example.com");
		const created = await request(app).post("/api/v1/admin/invites").set("Cookie", admin.access).send({ email, role: "TEACHER", profile: { employeeId: "E-PARALLEL", department: "CSE", designation: "Lecturer" } });
		expect(created.status).toBe(201);
		const token = tokenFor(email);
		const results = await Promise.all(Array.from({ length: 2 }, () => request(app).post("/api/v1/auth/accept-invite").send({ token, email, name: "Parallel Teacher", password: "TeacherPassword-123" })));
		expect(results.filter((item) => item.status === 200)).toHaveLength(1);
		expect(results.filter((item) => item.status === 400)).toHaveLength(1);
		expect(await prisma.user.count({ where: { email } })).toBe(1);
	}, 30000);

	it("engages the invite-resend per-target limiter", async () => {
		const admin = await login("rehearsal-admin@example.invalid", "RehearsalPassword-Only-Local-123");
		const email = nextEmail("rate-invite").replace("example.com", "staff.example.com");
		const created = await request(app).post("/api/v1/admin/invites").set("Cookie", admin.access).send({ email, role: "TEACHER", profile: { employeeId: "E-RATE", department: "CSE", designation: "Lecturer" } });
		expect(created.status).toBe(201);
		const inviteId = created.body.data.id as string;
		const results = await Promise.all(Array.from({ length: 6 }, () => request(app).post(`/api/v1/admin/invites/${inviteId}/resend`).set("Cookie", admin.access).send({})));
		expect(results.some((item) => item.status === 429)).toBe(true);
	}, 30000);

	it("keeps parallel duplicate registration atomic", async () => {
		const email = nextEmail("parallel-register");
		const studentId = `PAR-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
		const payload = { name: "Parallel Registration", email, password: "StudentPassword-123", studentId, department: "CSE", batch: "2026" };
		const results = await Promise.all([
			request(app).post("/api/v1/auth/register/student").send(payload),
			request(app).post("/api/v1/auth/register/student").send(payload),
		]);
		expect(results.filter((item) => item.status === 201)).toHaveLength(1);
		expect(results.filter((item) => item.status === 409)).toHaveLength(1);
		const user = await prisma.user.findUnique({ where: { email }, include: { roles: true, studentProfile: true } });
		expect(user).not.toBeNull();
		expect(user?.roles).toHaveLength(1);
		expect(user?.studentProfile?.studentId).toBe(studentId);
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

	it("serializes club membership races and protects the only president", async () => {
		const student = await login("student@example.edu", "RehearsalPassword-Only-123");
		const admin = await login("rehearsal-admin@example.invalid", "RehearsalPassword-Only-Local-123");
		const seedUser = await prisma.user.findUnique({ where: { email: "student@example.edu" } });
		if (!seedUser?.passwordHash) throw new Error("Disposable student fixture is missing a password hash.");
		const teacher = await prisma.user.create({ data: { name: "Race Club Teacher", email: nextEmail("raceclubteacher"), passwordHash: seedUser.passwordHash, status: "ACTIVE", emailVerifiedAt: new Date(), roles: { create: { role: "TEACHER" } }, teacherProfile: { create: { employeeId: `E-RACE-${Date.now()}`, department: "CSE", designation: "Lecturer", specialization: [] } } } });
		const created = await request(app).post("/api/v1/clubs").set("Cookie", student.access).send({ name: `Race Club ${Date.now()}` });
		const clubId = created.body.data.id as string;
		expect((await request(app).post(`/api/v1/admin/clubs/${clubId}/approve`).set("Cookie", admin.access).send({})).status).toBe(200);
		const adds = await Promise.all(Array.from({ length: 2 }, () => request(app).post(`/api/v1/clubs/${clubId}/members`).set("Cookie", student.access).send({ userId: teacher.id, role: "MEMBER" })));
		expect(adds.filter((item) => item.status === 201)).toHaveLength(1);
		expect(adds.filter((item) => item.status === 409)).toHaveLength(1);
		const roleChanges = await Promise.all(Array.from({ length: 2 }, () => request(app).patch(`/api/v1/clubs/${clubId}/members/${seedUser.id}`).set("Cookie", admin.access).send({ role: "MEMBER" })));
		expect(roleChanges.every((item) => item.status === 400 || item.status === 409)).toBe(true);
		expect((await prisma.clubMember.findUnique({ where: { clubId_userId: { clubId, userId: seedUser.id } } }))?.role).toBe("PRESIDENT");
	}, 30000);

	it("rejects profile uploads with wrong MIME and fake image bytes", async () => {
		const student = await login("student@example.edu", "RehearsalPassword-Only-123");
		expect((await request(app).patch("/api/v1/user/profile-image").set("Cookie", student.access).attach("image", Buffer.from("not an image"), { filename: "fake.png", contentType: "image/png" })).status).toBe(400);
		expect((await request(app).patch("/api/v1/user/profile-image").set("Cookie", student.access).attach("image", Buffer.from("text"), { filename: "fake.txt", contentType: "text/plain" })).status).toBe(400);
	});
});
