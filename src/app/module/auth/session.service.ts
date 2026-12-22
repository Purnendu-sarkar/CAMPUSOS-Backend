import crypto from "node:crypto";
import httpStatus from "http-status";
import { AppError } from "../../errors/AppError";
import { prisma } from "../../lib/prisma";
import { AUTH_LIFETIMES } from "./auth.constants";
import { jwtUtils } from "../../utils/jwt";
import config from "../../config";

const hashRefresh = (raw: string) => crypto.createHash("sha256").update(raw).digest("hex");

export const createSession = async (userId: string, rememberMe: boolean, meta?: { userAgent?: string; ipAddress?: string }) => {
	const id = crypto.randomUUID();
	const familyId = crypto.randomUUID();
	const rawRefresh = crypto.randomBytes(32).toString("base64url");
	const expiresAt = new Date(Date.now() + (rememberMe ? AUTH_LIFETIMES.rememberRefreshSeconds : AUTH_LIFETIMES.refreshSeconds) * 1000);
	const session = await prisma.session.create({ data: { id, userId, familyId, refreshTokenHash: hashRefresh(rawRefresh), rememberMe, expiresAt, userAgent: meta?.userAgent, ipAddress: meta?.ipAddress } });
	return { sessionId: session.id, refreshToken: rawRefresh, expiresAt };
};

export const accessTokenFor = (userId: string, sessionId: string) =>
	jwtUtils.createToken({ sub: userId, sid: sessionId, jti: crypto.randomUUID() }, config.jwt_access_secret, "15m");

export const rotateRefresh = async (rawRefresh: string, meta?: { userAgent?: string; ipAddress?: string }) => {
	const result = await prisma.$transaction(async (tx) => {
		const current = await tx.session.findUnique({ where: { refreshTokenHash: hashRefresh(rawRefresh) } });
		if (!current) throw new AppError(httpStatus.UNAUTHORIZED, "Invalid refresh token.");
		const now = new Date();
		if (current.revokedAt) {
			return { reuseFamilyId: current.familyId } as const;
		}
		const claimed = await tx.session.updateMany({ where: { id: current.id, revokedAt: null, expiresAt: { gt: now } }, data: { revokedAt: now, revokeReason: "ROTATED", lastUsedAt: now } });
		if (claimed.count !== 1) {
			return { reuseFamilyId: current.familyId } as const;
		}
		const rawNext = crypto.randomBytes(32).toString("base64url");
		const next = await tx.session.create({ data: { userId: current.userId, familyId: current.familyId, refreshTokenHash: hashRefresh(rawNext), rememberMe: current.rememberMe, expiresAt: new Date(Date.now() + (current.rememberMe ? AUTH_LIFETIMES.rememberRefreshSeconds : AUTH_LIFETIMES.refreshSeconds) * 1000), userAgent: meta?.userAgent ?? current.userAgent, ipAddress: meta?.ipAddress ?? current.ipAddress } });
		await tx.session.update({ where: { id: current.id }, data: { replacedById: next.id } });
		return { session: next, refreshToken: rawNext } as const;
	});
	if ("reuseFamilyId" in result) {
		await prisma.session.updateMany({ where: { familyId: result.reuseFamilyId, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: "REUSE_DETECTED" } });
		throw new AppError(httpStatus.UNAUTHORIZED, "Invalid refresh token.");
	}
	return result;
};

export const revokeSession = (sessionId: string, reason: "LOGOUT" | "PASSWORD_CHANGED" | "PASSWORD_RESET" | "ADMIN_ACTION" | "ACCOUNT_DISABLED" = "LOGOUT") => prisma.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: reason } });
export const revokeAllSessions = (userId: string, reason: "LOGOUT_ALL" | "PASSWORD_CHANGED" | "PASSWORD_RESET" | "ADMIN_ACTION" | "ACCOUNT_DISABLED" = "LOGOUT_ALL") => prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: reason } });
export const revokeSessionByRefresh = async (rawRefresh: string) => {
	const session = await prisma.session.findUnique({ where: { refreshTokenHash: hashRefresh(rawRefresh) } });
	if (session) await revokeSession(session.id, "LOGOUT");
};

export const sessionUtils = { hashRefresh, createSession, accessTokenFor, rotateRefresh, revokeSession, revokeAllSessions, revokeSessionByRefresh };
