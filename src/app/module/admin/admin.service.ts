import ejs from "ejs";
import httpStatus from "http-status";
import path from "node:path";
import { AuthTokenType, Role, UserStatus } from "../../../generated/prisma/enums";
import { Prisma } from "../../../generated/prisma/client";
import config from "../../config";
import { AppError } from "../../errors/AppError";
import { transporter } from "../../lib/nodemailer";
import { prisma } from "../../lib/prisma";
import { tokenUtils } from "../auth/token.service";
import { assertLastAdminProtection, assertSelfDisabling, isAllowedStatusTransition } from "./admin.constants";

type Actor = { id: string; email: string; name: string };
type AuditInput = { actorId: string; action: string; targetType: string; targetId?: string; metadata?: Prisma.InputJsonValue };
type ProfileInput = { teacherProfile?: { create: Prisma.TeacherProfileCreateWithoutUserInput }; studentProfile?: { create: Prisma.StudentProfileCreateWithoutUserInput }; alumniProfile?: { create: Prisma.AlumniProfileCreateWithoutUserInput } };
type Db = Prisma.TransactionClient | typeof prisma;
const DISABLING_STATUSES: readonly UserStatus[] = [UserStatus.SUSPENDED, UserStatus.DEACTIVATED, UserStatus.REJECTED];

const audit = (tx: Prisma.TransactionClient, input: AuditInput) => tx.auditLog.create({ data: input });
const sendStatusEmail = async (email: string, name: string, status: UserStatus) => {
	try {
		const html = await ejs.renderFile(path.join(process.cwd(), "src/app/templates", "alumni-review-email.ejs"), { name, status, approved: status === UserStatus.ACTIVE });
		await transporter.sendMail({ from: config.email_sender, to: email, subject: "CampusOS account status updated", html });
	} catch (error) {
		console.error("Admin status email delivery failed:", error instanceof Error ? error.message : "unknown error");
	}
};
const sendInviteEmail = async (email: string, role: Role, rawToken: string) => {
	try {
		const html = await ejs.renderFile(path.join(process.cwd(), "src/app/templates", "staff-invite-email.ejs"), { email, role, inviteUrl: `${config.frontend_url}/accept-invite#token=${encodeURIComponent(rawToken)}&email=${encodeURIComponent(email)}` });
		await transporter.sendMail({ from: config.email_sender, to: email, subject: "Your CampusOS invitation", html });
	} catch (error) {
		console.error("Admin invite email delivery failed:", error instanceof Error ? error.message : "unknown error");
	}
};
const safeListItem = (user: { id: string; name: string; email: string; status: UserStatus; createdAt: Date; roles: { role: Role }[] }) => ({ id: user.id, name: user.name, email: user.email, status: user.status, roles: user.roles.map((item) => item.role), createdAt: user.createdAt });
const lockAdminMutation = (db: Db) => db.$queryRaw(Prisma.sql`SELECT "id" FROM "users" WHERE "isDeleted" = false ORDER BY "id" LIMIT 1 FOR UPDATE`);
const assertNotLastAdmin = async (userId: string, db: Db = prisma) => {
	await lockAdminMutation(db);
	const isActiveAdmin = await db.userRole.findFirst({ where: { userId, role: Role.ADMIN, user: { status: UserStatus.ACTIVE, isDeleted: false } } });
	const activeAdminCount = await db.userRole.count({ where: { role: Role.ADMIN, user: { status: UserStatus.ACTIVE, isDeleted: false } } });
	assertLastAdminProtection(Boolean(isActiveAdmin), activeAdminCount);
};
const profileData = (role: Role, profile: Record<string, unknown> | undefined): ProfileInput => {
	if (role === Role.TEACHER) {
		if (!profile?.employeeId || !profile.department || !profile.designation) throw new AppError(httpStatus.BAD_REQUEST, "Teacher employee ID, department and designation are required.");
		return { teacherProfile: { create: { employeeId: profile.employeeId ? String(profile.employeeId) : null, department: String(profile.department), designation: String(profile.designation), specialization: Array.isArray(profile.specialization) ? profile.specialization.map(String) : [], officeRoom: profile.officeRoom ? String(profile.officeRoom) : null, bio: profile.bio ? String(profile.bio) : null } } };
	}
	if (role === Role.STUDENT) {
		if (!profile?.studentId || !profile.department || !profile.batch) throw new AppError(httpStatus.BAD_REQUEST, "Student ID, department and batch are required.");
		return { studentProfile: { create: { studentId: String(profile.studentId), department: String(profile.department), batch: String(profile.batch), semester: profile.semester ? String(profile.semester) : null } } };
	}
	if (role === Role.ALUMNI) {
		if (!profile?.department || !profile.graduationYear) throw new AppError(httpStatus.BAD_REQUEST, "Alumni department and graduation year are required.");
		return { alumniProfile: { create: { studentId: profile.studentId ? String(profile.studentId) : null, department: String(profile.department), graduationYear: Number(profile.graduationYear), currentCompany: profile.currentCompany ? String(profile.currentCompany) : null, designation: profile.designation ? String(profile.designation) : null, linkedinUrl: profile.linkedinUrl ? String(profile.linkedinUrl) : null } } };
	}
	return {};
};
export const validateRoleProfile = (role: Role, profile: Record<string, unknown> | undefined) => profileData(role, profile);

export const listUsers = async (query: { page: number; limit: number; search?: string; role?: Role; status?: UserStatus; sortBy: "createdAt" | "name" | "email"; sortOrder: "asc" | "desc" }) => {
	const where: Prisma.UserWhereInput = { isDeleted: false, ...(query.status ? { status: query.status } : {}), ...(query.search ? { OR: [{ name: { contains: query.search, mode: "insensitive" } }, { email: { contains: query.search, mode: "insensitive" } }] } : {}), ...(query.role ? { roles: { some: { role: query.role } } } : {}) };
	const [users, total] = await Promise.all([prisma.user.findMany({ where, skip: (query.page - 1) * query.limit, take: query.limit, orderBy: { [query.sortBy]: query.sortOrder }, include: { roles: true } }), prisma.user.count({ where })]);
	return { data: users.map(safeListItem), meta: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
};

export const getUserDetail = async (userId: string) => {
	const user = await prisma.user.findUnique({ where: { id: userId }, include: { roles: true, studentProfile: true, teacherProfile: true, alumniProfile: true, clubMemberships: { include: { club: true } }, auditLogs: { orderBy: { createdAt: "desc" }, take: 20 } } });
	if (!user || user.isDeleted) throw new AppError(httpStatus.NOT_FOUND, "User not found.");
	return { id: user.id, name: user.name, email: user.email, status: user.status, emailVerified: Boolean(user.emailVerifiedAt), imageUrl: user.imageUrl, createdAt: user.createdAt, roles: user.roles.map((item) => item.role), profiles: { student: user.studentProfile, teacher: user.teacherProfile, alumni: user.alumniProfile }, clubMemberships: user.clubMemberships, recentAuditLogs: user.auditLogs };
};

export const changeStatus = async (userId: string, targetStatus: UserStatus, reason: string | undefined, actor: Actor) => {
	const target = await prisma.user.findUnique({ where: { id: userId }, include: { roles: true } });
	if (!target || target.isDeleted) throw new AppError(httpStatus.NOT_FOUND, "User not found.");
	if (!target.emailVerifiedAt) throw new AppError(httpStatus.BAD_REQUEST, "Only verified users can receive a status change.");
	if (!isAllowedStatusTransition(target.status, targetStatus)) throw new AppError(httpStatus.CONFLICT, `Invalid status transition from ${target.status} to ${targetStatus}.`);
	assertSelfDisabling(actor.id, userId, targetStatus);
	let updated: { id: string; email: string; name: string; status: UserStatus };
	try {
		updated = await prisma.$transaction(async (tx) => {
		if (DISABLING_STATUSES.includes(targetStatus)) await lockAdminMutation(tx);
		const currentTarget = await tx.user.findUnique({ where: { id: userId }, include: { roles: true } });
		if (!currentTarget || currentTarget.isDeleted) throw new AppError(httpStatus.NOT_FOUND, "User not found.");
		if (!currentTarget.emailVerifiedAt) throw new AppError(httpStatus.BAD_REQUEST, "Only verified users can receive a status change.");
		if (!isAllowedStatusTransition(currentTarget.status, targetStatus)) throw new AppError(httpStatus.CONFLICT, `Invalid status transition from ${currentTarget.status} to ${targetStatus}.`);
		assertSelfDisabling(actor.id, userId, targetStatus);
		if (DISABLING_STATUSES.includes(targetStatus)) await assertNotLastAdmin(userId, tx);
		const user = await tx.user.update({ where: { id: userId }, data: { status: targetStatus } });
		if (DISABLING_STATUSES.includes(targetStatus)) await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: "ADMIN_ACTION" } });
		await audit(tx, { actorId: actor.id, action: `USER_${targetStatus}`, targetType: "USER", targetId: userId, metadata: reason ? { reason } : undefined });
		return user;
		}, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
	} catch (error) {
		if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") throw new AppError(httpStatus.CONFLICT, "The administrator status changed concurrently. Please retry.");
		throw error;
	}
	await sendStatusEmail(updated.email, updated.name, targetStatus);
	return { id: updated.id, status: updated.status };
};

export const grantRole = async (userId: string, role: Role, profile: Record<string, unknown> | undefined, actor: Actor) => {
	const target = await prisma.user.findUnique({ where: { id: userId }, include: { roles: true } });
	if (!target || target.isDeleted) throw new AppError(httpStatus.NOT_FOUND, "User not found.");
	if (target.roles.some((item) => item.role === role)) throw new AppError(httpStatus.CONFLICT, "User already has this role.");
	const profileInput = profileData(role, profile);
	await prisma.$transaction(async (tx) => {
		await tx.userRole.create({ data: { userId, role, grantedById: actor.id } });
		if (role === Role.TEACHER && profileInput.teacherProfile) await tx.teacherProfile.create({ data: { userId, ...(profileInput.teacherProfile.create as object) as Prisma.TeacherProfileCreateWithoutUserInput } });
		if (role === Role.STUDENT && profileInput.studentProfile) await tx.studentProfile.create({ data: { userId, ...(profileInput.studentProfile.create as object) as Prisma.StudentProfileCreateWithoutUserInput } });
		if (role === Role.ALUMNI && profileInput.alumniProfile) await tx.alumniProfile.create({ data: { userId, ...(profileInput.alumniProfile.create as object) as Prisma.AlumniProfileCreateWithoutUserInput } });
		await audit(tx, { actorId: actor.id, action: "ROLE_GRANTED", targetType: "USER", targetId: userId, metadata: { role } });
	});
	return getUserDetail(userId);
};

export const revokeRole = async (userId: string, role: Role, actor: Actor) => {
	if (role === Role.ADMIN && actor.id === userId) throw new AppError(httpStatus.FORBIDDEN, "An administrator cannot remove their own ADMIN role.");
	await prisma.$transaction(async (tx) => { if (role === Role.ADMIN) await assertNotLastAdmin(userId, tx); await tx.userRole.delete({ where: { userId_role: { userId, role } } }); await audit(tx, { actorId: actor.id, action: "ROLE_REVOKED", targetType: "USER", targetId: userId, metadata: { role } }); });
	return getUserDetail(userId);
};

export const convertToAlumni = async (userId: string, input: { graduationYear: number; currentCompany?: string; designation?: string }, actor: Actor) => {
	const target = await prisma.user.findUnique({ where: { id: userId }, include: { roles: true, studentProfile: true, alumniProfile: true } });
	if (!target?.studentProfile) throw new AppError(httpStatus.BAD_REQUEST, "A student profile is required for conversion.");
	if (target.status !== UserStatus.ACTIVE) throw new AppError(httpStatus.CONFLICT, "Only ACTIVE students can be converted.");
	if (target.alumniProfile || !target.roles.some((item) => item.role === Role.STUDENT)) throw new AppError(httpStatus.CONFLICT, "User cannot be converted to alumni.");
	await prisma.$transaction(async (tx) => { await tx.userRole.delete({ where: { userId_role: { userId, role: Role.STUDENT } } }); await tx.userRole.create({ data: { userId, role: Role.ALUMNI, grantedById: actor.id } }); await tx.alumniProfile.create({ data: { userId, studentId: target.studentProfile?.studentId, department: target.studentProfile?.department ?? "", graduationYear: input.graduationYear, currentCompany: input.currentCompany, designation: input.designation } }); await audit(tx, { actorId: actor.id, action: "STUDENT_CONVERTED_TO_ALUMNI", targetType: "USER", targetId: userId }); });
	return getUserDetail(userId);
};

export const createInvite = async (input: { email: string; role: Role; profile?: Record<string, unknown> }, actor: Actor) => {
	if (input.role === Role.TEACHER) profileData(Role.TEACHER, input.profile);
	const raw = tokenUtils.createRaw();
	const tokenHash = tokenUtils.hashToken(raw);
	const invite = await prisma.authToken.create({ data: { email: input.email.trim().toLowerCase(), type: AuthTokenType.INVITE, intendedRole: input.role, payload: input.profile as Prisma.InputJsonValue, createdById: actor.id, tokenHash, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
	await prisma.auditLog.create({ data: { actorId: actor.id, action: "INVITE_CREATED", targetType: "INVITE", targetId: invite.id, metadata: { email: invite.email, role: input.role } } });
	await sendInviteEmail(invite.email, input.role, raw);
	return { id: invite.id, email: invite.email, role: invite.intendedRole, expiresAt: invite.expiresAt };
};
export const listInvites = async (page: number, limit: number) => { const where = { type: AuthTokenType.INVITE, consumedAt: null, expiresAt: { gt: new Date() } }; const [data, total] = await Promise.all([prisma.authToken.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: "desc" }, select: { id: true, email: true, intendedRole: true, expiresAt: true, createdAt: true } }), prisma.authToken.count({ where })]); return { data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } }; };
export const resendInvite = async (inviteId: string, actor: Actor) => { const old = await prisma.authToken.findUnique({ where: { id: inviteId } }); if (!old || old.type !== AuthTokenType.INVITE || old.consumedAt || old.expiresAt <= new Date()) throw new AppError(httpStatus.NOT_FOUND, "Pending invitation not found."); await prisma.authToken.update({ where: { id: inviteId }, data: { consumedAt: new Date() } }); return createInvite({ email: old.email, role: old.intendedRole as Role, profile: old.payload as Record<string, unknown> | undefined }, actor); };
export const listAuditLogs = async (query: { page: number; limit: number; actorId?: string; action?: string; targetId?: string; targetType?: string }) => { const where: Prisma.AuditLogWhereInput = { ...(query.actorId ? { actorId: query.actorId } : {}), ...(query.action ? { action: query.action } : {}), ...(query.targetId ? { targetId: query.targetId } : {}), ...(query.targetType ? { targetType: query.targetType } : {}) }; const [data, total] = await Promise.all([prisma.auditLog.findMany({ where, skip: (query.page - 1) * query.limit, take: query.limit, orderBy: { createdAt: "desc" } }), prisma.auditLog.count({ where })]); return { data, meta: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } }; };

