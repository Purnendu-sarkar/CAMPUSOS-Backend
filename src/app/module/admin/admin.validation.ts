import { Role, UserStatus } from "../../../generated/prisma/enums";
import { z } from "zod";

const reason = z.string().trim().max(500).optional();
export const AdminValidation = {
	listUsersQuery: z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20), search: z.string().trim().max(100).optional(), role: z.enum(Role).optional(), status: z.enum(UserStatus).optional(), sortBy: z.enum(["createdAt", "name", "email"]).default("createdAt"), sortOrder: z.enum(["asc", "desc"]).default("desc") }).strict(),
	userParams: z.object({ id: z.uuid() }).strict(),
	statusBody: z.object({ reason }).strict(),
	grantRoleBody: z.object({ role: z.enum(Role), profile: z.record(z.string(), z.unknown()).optional() }).strict().superRefine((value, ctx) => {
		const profile = value.profile ?? {};
		const required = value.role === Role.TEACHER ? ["employeeId", "department", "designation"] : value.role === Role.STUDENT ? ["studentId", "department", "batch"] : value.role === Role.ALUMNI ? ["department", "graduationYear"] : [];
		for (const field of required) if (!profile[field]) ctx.addIssue({ code: "custom", path: ["profile", field], message: `${field} is required for ${value.role}.` });
	}),
	convertAlumniBody: z.object({ graduationYear: z.coerce.number().int().min(1950).max(new Date().getFullYear() + 1), currentCompany: z.string().trim().optional(), designation: z.string().trim().optional() }).strict(),
	roleParams: z.object({ id: z.uuid(), role: z.enum(Role) }).strict(),
	inviteBody: z.object({ email: z.email(), role: z.enum([Role.TEACHER, Role.MODERATOR, Role.ADMIN]), profile: z.record(z.string(), z.unknown()).optional() }).strict(),
	inviteParams: z.object({ id: z.uuid() }).strict(),
	inviteListQuery: z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) }).strict(),
	auditQuery: z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20), actorId: z.uuid().optional(), action: z.string().trim().max(100).optional(), targetId: z.uuid().optional(), targetType: z.string().trim().max(50).optional() }).strict(),
	acceptInviteBody: z.object({ token: z.string().min(43), email: z.email(), name: z.string().trim().min(2).max(100), password: z.string().min(10), profile: z.record(z.string(), z.unknown()).optional() }).strict(),
};

export type AdminStatusBody = z.infer<typeof AdminValidation.statusBody>;
