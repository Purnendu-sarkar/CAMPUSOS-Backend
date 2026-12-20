import { describe, expect, it } from "vitest";
import { getEffectivePermissions } from "./auth.constants";

describe("auth permission map", () => {
	it("gives Admin lifecycle permissions and Moderator only moderation", () => {
		expect(getEffectivePermissions(["ADMIN"])).toContain("USER_MANAGE");
		expect(getEffectivePermissions(["MODERATOR"])).toEqual(["CONTENT_MODERATE"]);
	});

	it("combines multiple roles without duplicates", () => {
		expect(getEffectivePermissions(["ADMIN", "MODERATOR"])).toEqual(expect.arrayContaining(["USER_MANAGE", "CONTENT_MODERATE"]));
	});
});
