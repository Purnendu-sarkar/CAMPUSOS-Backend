import { describe, expect, it } from "vitest";
import { assertPasswordPolicy, BCRYPT_COST, hashPassword, needsRehash } from "./password.service";

describe("password security policy", () => {
	it("enforces bcrypt's 72-byte maximum", () => {
		expect(() => assertPasswordPolicy("a".repeat(73))).toThrow();
		expect(() => assertPasswordPolicy("a".repeat(72))).not.toThrow();
	});
	it("recognizes hashes that need cost-factor rehashing", async () => {
		const hash = await hashPassword("test-password-123");
		expect(BCRYPT_COST).toBe(12);
		expect(needsRehash(hash)).toBe(false);
	});
});
