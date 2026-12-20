import type { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import { UserStatus, type Role } from "../../generated/prisma/enums";
import config from "../config";
import { AppError } from "../errors/AppError";
import { prisma } from "../lib/prisma";
import { getEffectivePermissions, type GlobalRole, type Permission } from "../module/auth/auth.constants";
import { jwtUtils } from "../utils/jwt";

declare global {
	namespace Express {
		interface Request {
			user?: { id: string; email: string; name: string; roles: GlobalRole[]; permissions: Permission[]; status: UserStatus; sessionId: string };
		}
	}
}

const createAuthMiddleware = (allowPending = false) => async (req: Request, _res: Response, next: NextFunction) => {
	try {
		const token = req.cookies?.accessToken;
		if (!token) throw new AppError(httpStatus.UNAUTHORIZED, "Authentication required.");
		const verified = jwtUtils.verifyToken(token, config.jwt_access_secret);
		if (!verified.success || !verified.data || typeof verified.data !== "object") throw new AppError(httpStatus.UNAUTHORIZED, "Authentication required.");
		const payload = verified.data as { sub?: string; sid?: string };
		if (!payload.sub || !payload.sid) throw new AppError(httpStatus.UNAUTHORIZED, "Authentication required.");
		const session = await prisma.session.findUnique({ where: { id: payload.sid }, include: { user: { include: { roles: true } } } });
		if (!session || session.revokedAt || session.expiresAt <= new Date() || session.user.isDeleted) throw new AppError(httpStatus.UNAUTHORIZED, "Authentication required.");
		const user = session.user;
		const roles = user.roles.map((item) => item.role as GlobalRole);
		if (user.status !== UserStatus.ACTIVE && !(allowPending && user.status === UserStatus.PENDING_APPROVAL)) throw new AppError(httpStatus.FORBIDDEN, "Account is not active.");
		req.user = { id: user.id, email: user.email, name: user.name, roles, permissions: getEffectivePermissions(roles), status: user.status, sessionId: session.id };
		next();
	} catch (error) {
		next(error);
	}
};

export const requireAuth = createAuthMiddleware(false);
export const requireAuthAllowPending = createAuthMiddleware(true);
export const auth = (...requiredRoles: Role[]) => async (req: Request, res: Response, next: NextFunction) => {
	await requireAuth(req, res, (error?: unknown) => {
		if (error) return next(error);
		if (!req.user || !requiredRoles.some((role) => req.user?.roles.includes(role as GlobalRole))) return next(new AppError(httpStatus.FORBIDDEN, "Forbidden."));
		next();
	});
};
export const requireRole = (...roles: GlobalRole[]) => auth(...(roles as Role[]));
export const requirePermission = (...permissions: Permission[]) => async (req: Request, res: Response, next: NextFunction) => {
	await requireAuth(req, res, (error?: unknown) => {
		if (error) return next(error);
		if (!req.user || !permissions.every((permission) => req.user?.permissions.includes(permission))) return next(new AppError(httpStatus.FORBIDDEN, "Forbidden."));
		next();
	});
};
export const requireClubRole = (...roles: ("PRESIDENT" | "ADMIN" | "MEMBER")[]) => async (req: Request, res: Response, next: NextFunction) => {
	await requireAuth(req, res, async (error?: unknown) => {
		if (error) return next(error);
		const clubId = req.params.clubId as string;
		if (!req.user || !clubId) return next(new AppError(httpStatus.FORBIDDEN, "Club scope is required."));
		const membership = await prisma.clubMember.findUnique({ where: { clubId_userId: { clubId, userId: req.user.id } } });
		if (!membership || !roles.includes(membership.role)) return next(new AppError(httpStatus.FORBIDDEN, "Forbidden."));
		next();
	});
};
export const authAllowPending = (...roles: Role[]) => async (req: Request, res: Response, next: NextFunction) => {
	await requireAuthAllowPending(req, res, (error?: unknown) => {
		if (error) return next(error);
		if (roles.length && (!req.user || !roles.some((role) => req.user?.roles.includes(role as GlobalRole)))) return next(new AppError(httpStatus.FORBIDDEN, "Forbidden."));
		next();
	});
};

export const assertOwnership = (ownerId: string, req: Request) => {
	if (!req.user || (ownerId !== req.user.id && !req.user.roles.includes("ADMIN"))) throw new AppError(httpStatus.FORBIDDEN, "Forbidden.");
};
