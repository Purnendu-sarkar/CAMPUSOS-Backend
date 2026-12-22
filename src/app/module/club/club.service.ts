import httpStatus from "http-status";
import { ClubRole, ClubStatus, Role, UserStatus } from "../../../generated/prisma/enums";
import { Prisma } from "../../../generated/prisma/client";
import { AppError } from "../../errors/AppError";
import { prisma } from "../../lib/prisma";
import { assertOnlyPresidentProtection, assertPresidentAssignmentAllowed, slugify } from "./club.policy";

type Actor = { id: string; roles: readonly string[] };
type ClubInput = { name: string; slug?: string; description?: string };
type MemberRole = "PRESIDENT" | "ADMIN" | "MEMBER";
type Db = Prisma.TransactionClient | typeof prisma;

const isGlobalAdmin = (actor: Actor) => actor.roles.includes(Role.ADMIN);
const audit = (db: Db, actorId: string, action: string, targetId: string, metadata?: Record<string, unknown>) => db.auditLog.create({ data: { actorId, action, targetType: "CLUB", targetId, metadata: metadata as Prisma.InputJsonValue | undefined } });

const getClubOrThrow = async (clubId: string, db: Db = prisma) => {
	const club = await db.club.findUnique({ where: { id: clubId }, include: { members: true } });
	if (!club) throw new AppError(httpStatus.NOT_FOUND, "Club not found.");
	return club;
};

const assertManageAccess = async (clubId: string, actor: Actor, presidentOnly = false, db: Db = prisma) => {
	const club = await getClubOrThrow(clubId, db);
	if (club.status === ClubStatus.SUSPENDED) throw new AppError(httpStatus.FORBIDDEN, "Suspended clubs cannot be managed.");
	if (isGlobalAdmin(actor)) return club;
	const membership = club.members.find((member) => member.userId === actor.id);
	if (!membership || (presidentOnly ? membership.role !== ClubRole.PRESIDENT : membership.role !== ClubRole.PRESIDENT && membership.role !== ClubRole.ADMIN)) throw new AppError(httpStatus.FORBIDDEN, "You do not have permission for this club.");
	return club;
};

const uniqueSlug = async (requested: string) => {
	const base = slugify(requested);
	if (!base) throw new AppError(httpStatus.BAD_REQUEST, "A valid club name or slug is required.");
	let slug = base;
	let suffix = 2;
	while (await prisma.club.findUnique({ where: { slug } })) slug = `${base}-${suffix++}`;
	return slug;
};

export const createClub = async (userId: string, payload: ClubInput) => {
	const slug = await uniqueSlug(payload.slug ?? payload.name);
	return prisma.club.create({ data: { name: payload.name.trim(), slug, description: payload.description?.trim(), createdById: userId, status: ClubStatus.PENDING } });
};

export const myClubs = (userId: string) => prisma.clubMember.findMany({ where: { userId, club: { status: { not: ClubStatus.REJECTED } } }, include: { club: true }, orderBy: { createdAt: "desc" } });

export const getClub = async (clubId: string, actor: Actor) => {
	const club = await getClubOrThrow(clubId);
	if (club.status === ClubStatus.SUSPENDED || club.status === ClubStatus.REJECTED) throw new AppError(httpStatus.NOT_FOUND, "Club not found.");
	const member = club.members.some((item) => item.userId === actor.id) || isGlobalAdmin(actor);
	if (club.status !== ClubStatus.ACTIVE && !member) throw new AppError(httpStatus.NOT_FOUND, "Club not found.");
	const base = { id: club.id, name: club.name, slug: club.slug, description: club.description, status: club.status, advisorId: club.advisorId, createdById: club.createdById, createdAt: club.createdAt };
	if (!member) return base;
	return { ...base, members: await prisma.clubMember.findMany({ where: { clubId }, include: { user: { select: { id: true, name: true, email: true, imageUrl: true } } }, orderBy: { createdAt: "asc" } }) };
};

export const approveClub = async (clubId: string, actor: Actor, advisorUserId?: string) => {
	const club = await getClubOrThrow(clubId);
	if (club.status !== ClubStatus.PENDING) throw new AppError(httpStatus.CONFLICT, "Only pending clubs can be approved.");
	if (advisorUserId) await assertTeacher(advisorUserId);
	const updated = await prisma.$transaction(async (tx) => {
		const approved = await tx.club.update({ where: { id: clubId }, data: { status: ClubStatus.ACTIVE, advisorId: advisorUserId } });
		await tx.clubMember.upsert({ where: { clubId_userId: { clubId, userId: club.createdById } }, update: { role: ClubRole.PRESIDENT }, create: { clubId, userId: club.createdById, role: ClubRole.PRESIDENT } });
		await tx.auditLog.create({ data: { actorId: actor.id, action: "CLUB_APPROVED", targetType: "CLUB", targetId: clubId, metadata: advisorUserId ? { advisorUserId } : undefined } });
		return approved;
	});
	return updated;
};

export const changeClubStatus = async (clubId: string, status: ClubStatus, actor: Actor, reason?: string) => {
	const club = await getClubOrThrow(clubId);
	if (status === ClubStatus.REJECTED && club.status !== ClubStatus.PENDING) throw new AppError(httpStatus.CONFLICT, "Only pending clubs can be rejected.");
	if (status === ClubStatus.SUSPENDED && club.status !== ClubStatus.ACTIVE) throw new AppError(httpStatus.CONFLICT, "Only active clubs can be suspended.");
	const updated = await prisma.club.update({ where: { id: clubId }, data: { status } });
	await audit(prisma, actor.id, `CLUB_${status}`, clubId, reason ? { reason } : undefined);
	return updated;
};

export const addMember = async (clubId: string, input: { userId?: string; email?: string; role?: MemberRole }, actor: Actor) => {
	return prisma.$transaction(async (tx) => {
		await tx.$queryRaw(Prisma.sql`SELECT id FROM "clubs" WHERE id = ${clubId} FOR UPDATE`);
		const club = await assertManageAccess(clubId, actor, false, tx);
		const target = await tx.user.findFirst({ where: { isDeleted: false, status: UserStatus.ACTIVE, ...(input.userId ? { id: input.userId } : { email: input.email?.trim().toLowerCase() }) }, include: { roles: true } });
		if (!target) throw new AppError(httpStatus.NOT_FOUND, "Active target user not found.");
		const role = input.role ?? ClubRole.MEMBER;
		if (role === ClubRole.PRESIDENT) assertPresidentAssignmentAllowed(isGlobalAdmin(actor));
		if (club.members.some((member) => member.userId === target.id)) throw new AppError(httpStatus.CONFLICT, "User is already a club member.");
		const member = await tx.clubMember.create({ data: { clubId, userId: target.id, role } });
		await audit(tx, actor.id, "CLUB_MEMBER_ADDED", clubId, { userId: target.id, role });
		return member;
	});
};

export const changeMemberRole = async (clubId: string, userId: string, role: MemberRole, actor: Actor) => {
	return prisma.$transaction(async (tx) => {
		await tx.$queryRaw(Prisma.sql`SELECT id FROM "clubs" WHERE id = ${clubId} FOR UPDATE`);
		const club = await assertManageAccess(clubId, actor, false, tx);
		const membership = club.members.find((member) => member.userId === userId);
		if (!membership) throw new AppError(httpStatus.NOT_FOUND, "Club member not found.");
		if (role === ClubRole.PRESIDENT && !isGlobalAdmin(actor) && !club.members.some((member) => member.userId === actor.id && member.role === ClubRole.PRESIDENT)) throw new AppError(httpStatus.FORBIDDEN, "Only the President or global Admin may assign a President.");
		assertOnlyPresidentProtection(membership.role === ClubRole.PRESIDENT, club.members.filter((member) => member.role === ClubRole.PRESIDENT).length, role);
		const updated = await tx.clubMember.update({ where: { clubId_userId: { clubId, userId } }, data: { role } });
		await audit(tx, actor.id, "CLUB_MEMBER_ROLE_CHANGED", clubId, { userId, role });
		return updated;
	});
};

export const removeMember = async (clubId: string, userId: string, actor: Actor) => {
	return prisma.$transaction(async (tx) => {
		await tx.$queryRaw(Prisma.sql`SELECT id FROM "clubs" WHERE id = ${clubId} FOR UPDATE`);
		const club = await assertManageAccess(clubId, actor, false, tx);
		const membership = club.members.find((member) => member.userId === userId);
		if (!membership) throw new AppError(httpStatus.NOT_FOUND, "Club member not found.");
		assertOnlyPresidentProtection(membership.role === ClubRole.PRESIDENT, club.members.filter((member) => member.role === ClubRole.PRESIDENT).length);
		await tx.clubMember.delete({ where: { clubId_userId: { clubId, userId } } });
		await audit(tx, actor.id, "CLUB_MEMBER_REMOVED", clubId, { userId });
		return { clubId, userId };
	});
};

const assertTeacher = async (userId: string) => {
	const teacher = await prisma.user.findUnique({ where: { id: userId }, include: { roles: true } });
	if (!teacher || teacher.status !== UserStatus.ACTIVE || !teacher.roles.some((item) => item.role === Role.TEACHER)) throw new AppError(httpStatus.BAD_REQUEST, "Advisor must be an ACTIVE user with the TEACHER role.");
};

export const setAdvisor = async (clubId: string, teacherUserId: string, actor: Actor) => {
	await assertManageAccess(clubId, actor, true);
	await assertTeacher(teacherUserId);
	const updated = await prisma.club.update({ where: { id: clubId }, data: { advisorId: teacherUserId } });
	await audit(prisma, actor.id, "CLUB_ADVISOR_ASSIGNED", clubId, { teacherUserId });
	return updated;
};

