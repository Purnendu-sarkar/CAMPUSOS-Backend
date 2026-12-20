import type { Prisma } from "../../../generated/prisma/client";
import { getEffectivePermissions, type GlobalRole } from "./auth.constants";

export const safeUserInclude = {
	roles: true,
	studentProfile: true,
	teacherProfile: true,
	alumniProfile: true,
	clubMemberships: { include: { club: true } },
} satisfies Prisma.UserInclude;

export const toAuthMe = (user: Prisma.UserGetPayload<{ include: typeof safeUserInclude }>) => {
	const roles = user.roles.map((item) => item.role as GlobalRole);
	return {
		id: user.id,
		name: user.name,
		email: user.email,
		imageUrl: user.imageUrl,
		status: user.status,
		emailVerified: Boolean(user.emailVerifiedAt),
		roles,
		permissions: getEffectivePermissions(roles),
		clubRoles: user.clubMemberships.map((member) => ({ clubId: member.clubId, clubName: member.club.name, clubSlug: member.club.slug, role: member.role })),
		profiles: { student: user.studentProfile, teacher: user.teacherProfile, alumni: user.alumniProfile },
		createdAt: user.createdAt,
	};
};
