import type { CookieOptions, Request, Response } from "express";
import httpStatus from "http-status";
import { Role, UserStatus } from "../../../generated/prisma/enums";
import config from "../../config";
import { AppError } from "../../errors/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import type { IAdminUsersQuery, IRequestUser } from "./auth.interface";
import { AuthService } from "./auth.service";

const getCookieOptions = (maxAge?: number): CookieOptions => ({
	httpOnly: true,
	secure: config.node_env === "production",
	sameSite: config.node_env === "production" ? "none" : "lax",
	...(maxAge !== undefined ? { maxAge } : {}),
});

const setAuthCookies = (
	res: Response,
	accessToken: string,
	refreshToken: string,
) => {
	res.cookie(
		"accessToken",
		accessToken,
		getCookieOptions(1000 * 60 * 60 * 24),
	);
	res.cookie(
		"refreshToken",
		refreshToken,
		getCookieOptions(1000 * 60 * 60 * 24 * 7),
	);
};

const clearAuthCookies = (res: Response) => {
	res.clearCookie("accessToken", getCookieOptions());
	res.clearCookie("refreshToken", getCookieOptions());
};

const registerStudent = catchAsync(async (req: Request, res: Response) => {
	await AuthService.registerStudent(req.body);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Verification OTP sent to your email.",
		data: null,
	});
});

const registerAlumni = catchAsync(async (req: Request, res: Response) => {
	await AuthService.registerAlumni(req.body);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Verification OTP sent to your email.",
		data: null,
	});
});

const verifyEmail = catchAsync(async (req: Request, res: Response) => {
	const result = await AuthService.verifyEmail(req.body);
	const { accessToken, refreshToken, user } = result;

	setAuthCookies(res, accessToken, refreshToken);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message:
			user.status === UserStatus.PENDING_APPROVAL
				? "Email verified. Your alumni account is pending University Admin approval."
				: "Email verified successfully.",
		data: {
			accessToken,
			refreshToken,
			user,
		},
	});
});

const resendOtp = catchAsync(async (req: Request, res: Response) => {
	await AuthService.resendOtp(req.body);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "A new verification OTP has been sent to your email.",
		data: null,
	});
});

const adminCreateUser = catchAsync(async (req: Request, res: Response) => {
	const result = await AuthService.adminCreateUser(req.body);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "User account created and credentials emailed successfully.",
		data: result,
	});
});

const reviewAlumni = catchAsync(async (req: Request, res: Response) => {
	const userId = req.params.userId as string;
	const reviewer = req.user as IRequestUser;
	const result = await AuthService.reviewAlumni(userId, req.body, reviewer);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message:
			result.status === UserStatus.ACTIVE
				? "Alumni account approved successfully."
				: "Alumni account rejected.",
		data: result,
	});
});

const getAdminUsers = catchAsync(async (req: Request, res: Response) => {
	const query: IAdminUsersQuery = {
		page: req.query.page ? Number(req.query.page) : undefined,
		limit: req.query.limit ? Number(req.query.limit) : undefined,
		role: req.query.role as Role | undefined,
		status: req.query.status as UserStatus | undefined,
		searchTerm: req.query.searchTerm as string | undefined,
		sortBy: req.query.sortBy as IAdminUsersQuery["sortBy"],
		sortOrder: req.query.sortOrder as IAdminUsersQuery["sortOrder"],
	};

	const result = await AuthService.getAdminUsers(query);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Users fetched successfully.",
		data: result.data,
		meta: result.meta,
	});
});

const loginUser = catchAsync(async (req: Request, res: Response) => {
	const result = await AuthService.loginUser(req.body);
	const { accessToken, refreshToken, user } = result;

	setAuthCookies(res, accessToken, refreshToken);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message:
			user.status === UserStatus.PENDING_APPROVAL
				? "Your alumni account is pending University Admin approval."
				: "User logged in successfully.",
		data: {
			accessToken,
			refreshToken,
			user,
		},
	});
});

const googleLogin = catchAsync(async (req: Request, res: Response) => {
	const result = await AuthService.googleLogin(req.body);
	const { accessToken, refreshToken, user } = result;

	setAuthCookies(res, accessToken, refreshToken);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Logged in with Google successfully.",
		data: {
			accessToken,
			refreshToken,
			user,
		},
	});
});

const refreshToken = catchAsync(async (req: Request, res: Response) => {
	const token = req.cookies?.refreshToken || req.body?.refreshToken;
	if (!token) {
		throw new AppError(httpStatus.UNAUTHORIZED, "Refresh token is missing.");
	}

	const result = await AuthService.refreshToken(token);
	setAuthCookies(res, result.accessToken, result.refreshToken);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "New tokens generated successfully.",
		data: result,
	});
});

const logout = catchAsync(async (_req: Request, res: Response) => {
	clearAuthCookies(res);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Logged out successfully.",
		data: null,
	});
});

const getMe = catchAsync(async (req: Request, res: Response) => {
	const user = req.user as IRequestUser;
	if (!user) {
		throw new AppError(
			httpStatus.UNAUTHORIZED,
			"User information is missing in the request.",
		);
	}

	const result = await AuthService.getMe(user);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "User profile fetched successfully.",
		data: result,
	});
});

const changePassword = catchAsync(async (req: Request, res: Response) => {
	const user = req.user as IRequestUser;
	await AuthService.changePassword(user.userId, req.body);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Password changed successfully.",
		data: null,
	});
});

const forgotPassword = catchAsync(async (req: Request, res: Response) => {
	await AuthService.forgotPassword(req.body);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: `OTP sent to email: ${req.body.email}`,
		data: null,
	});
});

const resetPassword = catchAsync(async (req: Request, res: Response) => {
	await AuthService.resetPassword(req.body);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Password reset successfully.",
		data: null,
	});
});

export const AuthController = {
	registerStudent,
	registerAlumni,
	verifyEmail,
	resendOtp,
	adminCreateUser,
	reviewAlumni,
	getAdminUsers,
	loginUser,
	googleLogin,
	refreshToken,
	logout,
	getMe,
	changePassword,
	forgotPassword,
	resetPassword,
};
