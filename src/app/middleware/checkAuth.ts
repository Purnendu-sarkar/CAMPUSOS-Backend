import type { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import type { JwtPayload } from "jsonwebtoken";
import { type Role, UserStatus } from "../../generated/prisma/enums";
import config from "../config";
import { AppError } from "../errors/AppError";
import { prisma } from "../lib/prisma";
import { catchAsync } from "../utils/catchAsync";
import { jwtUtils } from "../utils/jwt";

declare global {
	namespace Express {
		interface Request {
			user?: {
				email: string;
				name: string;
				userId: string;
				role: Role;
			};
		}
	}
}

interface IAuthOptions {
	allowPendingApproval?: boolean;
}

const createAuthMiddleware = (
	requiredRoles: Role[],
	options: IAuthOptions = {},
) => {
	return catchAsync(async (req: Request, _res: Response, next: NextFunction) => {
		const token = req.cookies?.accessToken
			? req.cookies.accessToken
			: req.headers.authorization?.startsWith("Bearer ")
				? req.headers.authorization.split(" ")[1]
				: req.headers.authorization;

		if (!token) {
			throw new AppError(
				httpStatus.UNAUTHORIZED,
				"You are not logged in. Please log in to access this resource.",
			);
		}

		const verifiedToken = jwtUtils.verifyToken(token, config.jwt_access_secret);

		if (!verifiedToken.success || !verifiedToken.data) {
			throw new AppError(
				httpStatus.UNAUTHORIZED,
				verifiedToken.error || "Invalid or expired token.",
			);
		}

		const { email, userId, role } = verifiedToken.data as JwtPayload;

		if (requiredRoles.length && !requiredRoles.includes(role)) {
			throw new AppError(
				httpStatus.FORBIDDEN,
				"Forbidden. You do not have permission to access this resource.",
			);
		}

		const user = await prisma.user.findUnique({
			where: { id: userId },
			select: {
				id: true,
				email: true,
				name: true,
				role: true,
				status: true,
				isVerified: true,
				isDeleted: true,
			},
		});

		if (!user || user.isDeleted) {
			throw new AppError(
				httpStatus.UNAUTHORIZED,
				"User account not found. Please log in again.",
			);
		}

		if (user.role !== role || user.email !== email) {
			throw new AppError(
				httpStatus.UNAUTHORIZED,
				"Session mismatch. Please log in again.",
			);
		}

		if (!user.isVerified) {
			throw new AppError(
				httpStatus.FORBIDDEN,
				"Please verify your email before accessing this resource.",
			);
		}

		if (
			user.status === UserStatus.BLOCKED ||
			user.status === UserStatus.SUSPENDED
		) {
			throw new AppError(
				httpStatus.FORBIDDEN,
				`Your account is ${user.status.toLowerCase()}. Please contact administration.`,
			);
		}

		if (
			user.status === UserStatus.PENDING_APPROVAL &&
			!options.allowPendingApproval
		) {
			throw new AppError(
				httpStatus.FORBIDDEN,
				"Your account is pending University Admin approval.",
			);
		}

		if (
			user.status !== UserStatus.ACTIVE &&
			!(user.status === UserStatus.PENDING_APPROVAL && options.allowPendingApproval)
		) {
			throw new AppError(
				httpStatus.FORBIDDEN,
				"Account is not active.",
			);
		}

		req.user = {
			email: user.email,
			name: user.name,
			userId: user.id,
			role: user.role,
		};

		next();
	});
};

export const auth = (...requiredRoles: Role[]) =>
	createAuthMiddleware(requiredRoles);

export const authAllowPending = (...requiredRoles: Role[]) =>
	createAuthMiddleware(requiredRoles, { allowPendingApproval: true });
