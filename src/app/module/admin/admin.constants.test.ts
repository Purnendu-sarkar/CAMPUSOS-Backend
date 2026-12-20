import { describe, expect, it } from "vitest";
import { Role, UserStatus } from "../../../generated/prisma/enums";
import { assertLastAdminProtection, assertSelfDisabling, isAllowedStatusTransition } from "./admin.constants";
import { PERMISSIONS, getEffectivePermissions } from "../auth/auth.constants";
import { AdminValidation } from "./admin.validation";

describe("admin lifecycle policy", () => {
	it("allows only the declared status transitions", () => {
		expect(isAllowedStatusTransition(UserStatus.PENDING_APPROVAL, UserStatus.ACTIVE)).toBe(true);
		expect(isAllowedStatusTransition(UserStatus.PENDING_APPROVAL, UserStatus.SUSPENDED)).toBe(false);
		expect(isAllowedStatusTransition(UserStatus.ACTIVE, UserStatus.SUSPENDED)).toBe(true);
		expect(isAllowedStatusTransition(UserStatus.REJECTED, UserStatus.ACTIVE)).toBe(false);
	});
	it("blocks self disabling and last-admin changes", () => {
		expect(() => assertSelfDisabling("admin-1", "admin-1", UserStatus.DEACTIVATED)).toThrow();
		expect(() => assertLastAdminProtection(true, 1)).toThrow();
		expect(() => assertLastAdminProtection(true, 2)).not.toThrow();
		expect(Role.ADMIN).toBe("ADMIN");
	});
	it("keeps moderator permissions separate from admin lifecycle permissions", () => {
		expect(getEffectivePermissions(["MODERATOR"])).not.toContain(PERMISSIONS.manageUsers);
		expect(AdminValidation.grantRoleBody.safeParse({ role: Role.TEACHER }).success).toBe(false);
		expect(AdminValidation.grantRoleBody.safeParse({ role: Role.TEACHER, profile: { employeeId: "T-1", department: "CSE", designation: "Lecturer" } }).success).toBe(true);
	});
});
