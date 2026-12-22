import { describe, expect, it } from "vitest";
import { assertGoogleEmailVerified } from "./google-identity";

describe("Google identity verification", () => {
	it("accepts only an explicitly verified email claim", () => {
		expect(() => assertGoogleEmailVerified({ email_verified: true })).not.toThrow();
		expect(() => assertGoogleEmailVerified({ email_verified: false })).toThrow("Invalid Google credential.");
		expect(() => assertGoogleEmailVerified(undefined)).toThrow("Invalid Google credential.");
	});
});
