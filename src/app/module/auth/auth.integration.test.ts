import { describe, expect, it, beforeAll } from "vitest";
import request from "supertest";

const integration = process.env.TEST_DATABASE_URL ? describe : describe.skip;

integration("authentication integration against TEST_DATABASE_URL", () => {
	let app: Awaited<typeof import("../../../app")>["default"];
	let accessCookie = "";
	let refreshCookie = "";

	beforeAll(async () => {
		process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
		process.env.EMAIL_SENDER ??= "integration@example.invalid";
		const imported = await import("../../../app");
		app = imported.default;
	});

	it("logs in through the real API without returning token values", async () => {
		const response = await request(app).post("/api/v1/auth/login").send({ email: "student@example.edu", password: "RehearsalPassword-Only-123" });
		expect(response.status).toBe(200);
		expect(response.body.data).not.toHaveProperty("accessToken");
		expect(response.body.data).not.toHaveProperty("refreshToken");
		const cookies = response.headers["set-cookie"] as unknown as string[];
		accessCookie = cookies.find((cookie) => cookie.startsWith("accessToken="))?.split(";")[0] ?? "";
		refreshCookie = cookies.find((cookie) => cookie.startsWith("refreshToken="))?.split(";")[0] ?? "";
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
		const rotatedCookie = (first.headers["set-cookie"] as unknown as string[]).find((cookie) => cookie.startsWith("refreshToken="))?.split(";")[0] ?? "";
		expect(rotatedCookie).not.toBe("");
		const reuse = await request(app).post("/api/v1/auth/refresh-token").set("Cookie", refreshCookie);
		expect(reuse.status).toBe(401);
		const familyRevoked = await request(app).post("/api/v1/auth/refresh-token").set("Cookie", rotatedCookie);
		expect(familyRevoked.status).toBe(401);
	});
});
