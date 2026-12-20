import { describe, expect, it } from "vitest";
import { assertOnlyPresidentProtection, assertPresidentAssignmentAllowed, slugify } from "./club.policy";

describe("club authorization policy", () => {
	it("normalizes club slugs", () => {
		expect(slugify("  Robotics & AI Club  ")).toBe("robotics-ai-club");
	});
	it("restricts President assignment to global admins", () => {
		expect(() => assertPresidentAssignmentAllowed(false)).toThrow();
		expect(() => assertPresidentAssignmentAllowed(true)).not.toThrow();
	});
	it("protects the only President", () => {
		expect(() => assertOnlyPresidentProtection(true, 1, "ADMIN")).toThrow();
		expect(() => assertOnlyPresidentProtection(true, 1)).toThrow();
		expect(() => assertOnlyPresidentProtection(true, 2, "ADMIN")).not.toThrow();
	});
});
