import { describe, expect, it } from "vitest";
import { EnvSchema } from "./env";

const base = {
	NODE_ENV: "development",
	DATABASE_URL: "postgresql://localhost/test",
	JWT_ACCESS_SECRET: "a".repeat(32),
	AUTH_TOKEN_PEPPER: "b".repeat(32),
	FRONTEND_URL: "http://localhost:3000,http://localhost:3001",
};

describe("environment contract", () => {
	it("parses a validated origin allowlist", () => {
		const parsed = EnvSchema.parse(base);
		expect(parsed.FRONTEND_URL).toEqual(["http://localhost:3000", "http://localhost:3001"]);
	});

	it("rejects malformed origin entries", () => {
		expect(EnvSchema.safeParse({ ...base, FRONTEND_URL: "http://localhost:3000,not-a-url" }).success).toBe(false);
	});

	it("requires SMTP and Cloudinary names in production", () => {
		const result = EnvSchema.safeParse({ ...base, NODE_ENV: "production", FRONTEND_URL: "http://localhost:3000" });
		expect(result.success).toBe(false);
		if (!result.success) expect(result.error.issues.map((issue) => issue.path[0])).toEqual(expect.arrayContaining(["SMTP_USER", "SMTP_PASSWORD", "EMAIL_SENDER", "CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"]));
	});
});
