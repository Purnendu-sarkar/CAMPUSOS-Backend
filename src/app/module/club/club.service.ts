import httpStatus from "http-status";
import { ClubRole, ClubStatus, Role } from "../../../generated/prisma/enums";
import { AppError } from "../../errors/AppError";
import { prisma } from "../../lib/prisma";

export const createClub = async (userId: string, payload: { name: string; slug: string; description?: string }) => prisma.club.create({ data: { ...payload, createdById: userId } });
export const myClubs = (userId: string) => prisma.clubMember.findMany({ where: { userId }, include: { club: true } });
export const addMember = async (clubId: string, userId: string, role: "PRESIDENT" | "ADMIN" | "MEMBER") => {
	if (role === "PRESIDENT") throw new AppError(httpStatus.FORBIDDEN, "Only a global Admin may assign a President.");
	return prisma.clubMember.upsert({ where: { clubId_userId: { clubId, userId } }, update: { role }, create: { clubId, userId, role } });
};
export const approveClub = async (clubId: string, actorId: string) => {
	const club = await prisma.club.update({ where: { id: clubId }, data: { status: ClubStatus.ACTIVE } });
	await prisma.clubMember.upsert({ where: { clubId_userId: { clubId, userId: club.createdById } }, update: { role: ClubRole.PRESIDENT }, create: { clubId, userId: club.createdById, role: ClubRole.PRESIDENT } });
	await prisma.auditLog.create({ data: { actorId, action: "CLUB_APPROVED", targetType: "CLUB", targetId: clubId } });
	return club;
};
export const setAdvisor = async (clubId: string, teacherUserId: string) => {
	const teacher = await prisma.user.findUnique({ where: { id: teacherUserId }, include: { roles: true } });
	if (!teacher?.roles.some((item) => item.role === Role.TEACHER)) throw new AppError(httpStatus.BAD_REQUEST, "Advisor must have the Teacher role.");
	return prisma.club.update({ where: { id: clubId }, data: { advisorId: teacherUserId } });
};
