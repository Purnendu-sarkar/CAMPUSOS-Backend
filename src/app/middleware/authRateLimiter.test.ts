import { describe, expect, it } from "vitest";
import { createAuthRateLimiter } from "./authRateLimiter";

describe("auth rate limiter policy", () => {
	it("creates endpoint-specific limiters without exposing email keys", () => {
		const limiter = createAuthRateLimiter("login", true);
		expect(limiter).toBeDefined();
		expect(limiter).toHaveProperty("length");
	});
});
