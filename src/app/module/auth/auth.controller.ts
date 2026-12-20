import type { CookieOptions, Request, Response } from "express";
import httpStatus from "http-status";
import config from "../../config";
import { AppError } from "../../errors/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { AUTH_COOKIE_NAMES, AUTH_LIFETIMES } from "./auth.constants";
import type { IAdminUsersQuery } from "./auth.interface";
import { AuthService } from "./auth.service";

const cookie = (maxAge: number, path = "/"): CookieOptions => ({ httpOnly: true, secure: config.node_env === "production", sameSite: "lax", path, maxAge: maxAge * 1000 });
const setCookies = (res: Response, accessToken: string, refreshToken: string, rememberMe = false) => {
	res.cookie(AUTH_COOKIE_NAMES.access, accessToken, cookie(AUTH_LIFETIMES.accessSeconds));
	res.cookie(AUTH_COOKIE_NAMES.refresh, refreshToken, cookie(rememberMe ? AUTH_LIFETIMES.rememberRefreshSeconds : AUTH_LIFETIMES.refreshSeconds, "/api/v1/auth"));
};
const clearCookies = (res: Response) => {
	res.clearCookie(AUTH_COOKIE_NAMES.access, cookie(0));
	res.clearCookie(AUTH_COOKIE_NAMES.refresh, cookie(0, "/api/v1/auth"));
};
const meta = (req: Request) => ({ userAgent: req.get("user-agent") ?? undefined, ipAddress: req.ip });
const resultWithCookies = (res: Response, result: { accessToken: string | null; refreshToken: string | null; user?: unknown }, rememberMe = false) => {
	if (result.accessToken && result.refreshToken) setCookies(res, result.accessToken, result.refreshToken, rememberMe);
	return result.user ?? null;
};

const registerStudent = catchAsync(async (req, res) => { await AuthService.registerStudent(req.body); sendResponse(res, { statusCode: httpStatus.CREATED, success: true, message: "If registration is valid, a verification code was sent.", data: null }); });
const registerAlumni = catchAsync(async (req, res) => { await AuthService.registerAlumni(req.body); sendResponse(res, { statusCode: httpStatus.CREATED, success: true, message: "If registration is valid, a verification code was sent.", data: null }); });
const verifyEmail = catchAsync(async (req, res) => { const result = await AuthService.verifyEmail(req.body, meta(req)); const user = resultWithCookies(res, result); sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Email verification processed.", data: user }); });
const resendOtp = catchAsync(async (req, res) => { await AuthService.resendOtp(req.body); sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "If the request is valid, a verification code was sent.", data: null }); });
const loginUser = catchAsync(async (req, res) => { const result = await AuthService.loginUser(req.body, meta(req)); const user = resultWithCookies(res, result, Boolean(req.body.rememberMe)); sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Logged in successfully.", data: user }); });
const googleLogin = catchAsync(async (req, res) => { const result = await AuthService.googleLogin(req.body, meta(req)); const user = resultWithCookies(res, result); sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Logged in successfully.", data: user }); });
const refreshToken = catchAsync(async (req, res) => { const token = req.cookies?.[AUTH_COOKIE_NAMES.refresh]; if (!token) throw new AppError(httpStatus.UNAUTHORIZED, "Authentication required."); const result = await AuthService.refreshToken(token, meta(req)); setCookies(res, result.accessToken, result.refreshToken, result.rememberMe); sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Session refreshed.", data: null }); });
const logout = catchAsync(async (req, res) => { const token = req.cookies?.[AUTH_COOKIE_NAMES.refresh]; if (token) { try { await AuthService.revokeSessionByRefresh(token); } catch { /* cookie clearing is intentionally idempotent */ } } clearCookies(res); sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Logged out successfully.", data: null }); });
const logoutAll = catchAsync(async (req, res) => { if (req.user) await AuthService.revokeAllSessions(req.user.id, "LOGOUT_ALL"); clearCookies(res); sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Logged out from all devices.", data: null }); });
const getMe = catchAsync(async (req, res) => { if (!req.user) throw new AppError(httpStatus.UNAUTHORIZED, "Authentication required."); sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "User profile fetched successfully.", data: await AuthService.getMe(req.user.id) }); });
const changePassword = catchAsync(async (req, res) => { if (!req.user) throw new AppError(httpStatus.UNAUTHORIZED, "Authentication required."); await AuthService.changePassword(req.user.id, req.user.sessionId, req.body); clearCookies(res); sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Password changed successfully.", data: null }); });
const forgotPassword = catchAsync(async (req, res) => { await AuthService.forgotPassword(req.body); sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "If the account exists, reset instructions were sent.", data: null }); });
const resetPassword = catchAsync(async (req, res) => { await AuthService.resetPassword(req.body); clearCookies(res); sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Password reset successfully.", data: null }); });
const acceptInvite = catchAsync(async (req, res) => { const result = await AuthService.acceptInvite(req.body.token, req.body, meta(req)); const user = resultWithCookies(res, result); sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Invitation accepted.", data: user }); });
const createInvite = catchAsync(async (req, res) => { if (!req.user) throw new AppError(httpStatus.UNAUTHORIZED, "Authentication required."); await AuthService.createInvite(req.body, req.user.id); sendResponse(res, { statusCode: httpStatus.CREATED, success: true, message: "Invitation sent if the request is valid.", data: null }); });
const reviewAlumni = catchAsync(async (req, res) => { if (!req.user) throw new AppError(httpStatus.UNAUTHORIZED, "Authentication required."); const result = await AuthService.reviewAlumni(req.params.userId as string, req.body, req.user.id); sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "User review completed.", data: result }); });
const getAdminUsers = catchAsync(async (req, res) => { const result = await AuthService.getAdminUsers(req.query as IAdminUsersQuery); sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Users fetched successfully.", data: result.data, meta: result.meta }); });
const previewInvite = catchAsync(async (req, res) => { const { previewInvite: preview } = await import("./token.service"); sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Invitation fetched.", data: await preview(req.params.token as string) }); });

export const AuthController = { registerStudent, registerAlumni, verifyEmail, resendOtp, loginUser, googleLogin, refreshToken, logout, logoutAll, getMe, changePassword, forgotPassword, resetPassword, acceptInvite, createInvite, reviewAlumni, getAdminUsers, previewInvite };
