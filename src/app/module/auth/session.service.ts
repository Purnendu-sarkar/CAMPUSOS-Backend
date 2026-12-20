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
	const current = await prisma.session.findUnique({ where: { refreshTokenHash: hashRefresh(rawRefresh) } });
	if (!current) throw new AppError(httpStatus.UNAUTHORIZED, "Invalid refresh token.");
	if (current.revokedAt) {
		await prisma.session.updateMany({ where: { familyId: current.familyId, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: "REUSE_DETECTED" } });
		throw new AppError(httpStatus.UNAUTHORIZED, "Invalid refresh token.");
	}
	if (current.expiresAt <= new Date()) throw new AppError(httpStatus.UNAUTHORIZED, "Invalid refresh token.");
	const rawNext = crypto.randomBytes(32).toString("base64url");
	const next = await prisma.session.create({ data: { userId: current.userId, familyId: current.familyId, refreshTokenHash: hashRefresh(rawNext), rememberMe: current.rememberMe, expiresAt: new Date(Date.now() + (current.rememberMe ? AUTH_LIFETIMES.rememberRefreshSeconds : AUTH_LIFETIMES.refreshSeconds) * 1000), userAgent: meta?.userAgent ?? current.userAgent, ipAddress: meta?.ipAddress ?? current.ipAddress } });
	await prisma.session.update({ where: { id: current.id }, data: { revokedAt: new Date(), revokeReason: "ROTATED", replacedById: next.id, lastUsedAt: new Date() } });
	return { session: next, refreshToken: rawNext };
};

export const revokeSession = (sessionId: string, reason: "LOGOUT" | "PASSWORD_CHANGED" | "PASSWORD_RESET" | "ADMIN_ACTION" | "ACCOUNT_DISABLED" = "LOGOUT") => prisma.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: reason } });
export const revokeAllSessions = (userId: string, reason: "LOGOUT_ALL" | "PASSWORD_CHANGED" | "PASSWORD_RESET" | "ADMIN_ACTION" | "ACCOUNT_DISABLED" = "LOGOUT_ALL") => prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: reason } });
export const revokeSessionByRefresh = async (rawRefresh: string) => {
	const session = await prisma.session.findUnique({ where: { refreshTokenHash: hashRefresh(rawRefresh) } });
	if (session) await revokeSession(session.id, "LOGOUT");
};

export const sessionUtils = { hashRefresh, createSession, accessTokenFor, rotateRefresh, revokeSession, revokeAllSessions, revokeSessionByRefresh };
