import { ClubRole, ClubStatus } from "../../../generated/prisma/enums";
import { z } from "zod";

export const ClubValidation = {
	clubParams: z.object({ clubId: z.uuid() }).strict(),
	memberParams: z.object({ clubId: z.uuid(), userId: z.uuid() }).strict(),
	create: z.object({ name: z.string().trim().min(2).max(100), slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80).optional(), description: z.string().trim().max(1000).optional() }).strict(),
	addMember: z.object({ userId: z.uuid().optional(), email: z.email().optional(), role: z.enum(ClubRole).optional() }).strict().refine((value) => Boolean(value.userId || value.email), { message: "userId or email is required" }),
	memberRole: z.object({ role: z.enum(ClubRole) }).strict(),
	advisor: z.object({ teacherUserId: z.uuid() }).strict(),
	adminAction: z.object({ reason: z.string().trim().max(500).optional(), advisorUserId: z.uuid().optional() }).strict(),
	adminStatus: z.object({ reason: z.string().trim().max(500).optional() }).strict(),
	status: z.enum(ClubStatus),
};
