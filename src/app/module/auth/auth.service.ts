import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import ejs from "ejs";
import type { TokenPayload } from "google-auth-library";
import httpStatus from "http-status";
import path from "node:path";
import { Role, UserStatus } from "../../../generated/prisma/enums";
import config from "../../config";
import { AppError } from "../../errors/AppError";
import { googleClient } from "../../lib/googleAuth";
import { transporter } from "../../lib/nodemailer";
import { prisma } from "../../lib/prisma";
import { getEffectivePermissions, type GlobalRole } from "./auth.constants";
import type { IAdminUsersQuery, IChangePasswordPayload, IForgotPasswordPayload, IGoogleLoginPayload, ILoginUserPayload, IRegisterAlumniPayload, IRegisterStudentPayload, IResetPasswordPayload, IReviewAlumniPayload, IVerifyEmailPayload } from "./auth.interface";
import { issueInvite, issueOtp, verifyOtp } from "./token.service";
import { accessTokenFor, createSession, revokeAllSessions, revokeSession, revokeSessionByRefresh, rotateRefresh } from "./session.service";
import { safeUserInclude, toAuthMe } from "./user.mapper";

const BCRYPT_COST = 12;
const publicUser = (user: { id: string; name: string; email: string; status: UserStatus; imageUrl: string | null }) => ({ id: user.id, name: user.name, email: user.email, status: user.status, imageUrl: user.imageUrl });
const officialDomains = () => new Set(config.official_email_domains.split(",").map((value) => value.trim().toLowerCase()).filter(Boolean));
const isOfficialEmail = (email: string) => officialDomains().has(email.split("@")[1]?.toLowerCase() ?? "");
const hashPassword = (password: string) => bcrypt.hash(password, BCRYPT_COST);
const sendMail = async (to: string, subject: string, templateFile: string, data: Record<string, unknown>) => {
	try {
		const html = await ejs.renderFile(path.join(process.cwd(), "src/app/templates", templateFile), data);
		await transporter.sendMail({ from: config.email_sender, to, subject, html });
	} catch (error) {
		console.error("Authentication email delivery failed:", error instanceof Error ? error.message : "unknown error");
	}
};
const assertPassword = (password: string) => {
	if (Buffer.byteLength(password, "utf8") > 72 || password.length < 10) throw new AppError(httpStatus.BAD_REQUEST, "Password must be 10 to 72 bytes long.");
};
const assertCanLogin = (user: { isDeleted: boolean; status: UserStatus; emailVerifiedAt: Date | null }) => {
	if (user.isDeleted || user.status !== UserStatus.ACTIVE && user.status !== UserStatus.PENDING_APPROVAL) throw new AppError(httpStatus.UNAUTHORIZED, "Invalid email or password.");
	if (!user.emailVerifiedAt) throw new AppError(httpStatus.UNAUTHORIZED, "Invalid email or password.");
};
const createAuthResult = async (userId: string, rememberMe = false, meta?: { userAgent?: string; ipAddress?: string }) => {
	const user = await prisma.user.findUnique({ where: { id: userId }, include: safeUserInclude });
	if (!user) throw new AppError(httpStatus.NOT_FOUND, "User not found.");
	const session = await createSession(user.id, rememberMe, meta);
	return { accessToken: accessTokenFor(user.id, session.sessionId), refreshToken: session.refreshToken, user: toAuthMe(user) };
};

const registerStudent = async (payload: IRegisterStudentPayload) => {
	assertPassword(payload.password);
	const email = payload.email.trim().toLowerCase();
	if (await prisma.user.findUnique({ where: { email } })) throw new AppError(httpStatus.CONFLICT, "Registration could not be completed.");
	if (await prisma.studentProfile.findUnique({ where: { studentId: payload.studentId.trim() } })) throw new AppError(httpStatus.CONFLICT, "Registration could not be completed.");
	const user = await prisma.user.create({ data: { name: payload.name.trim(), email, passwordHash: await hashPassword(payload.password), status: UserStatus.PENDING_VERIFICATION, studentProfile: { create: { studentId: payload.studentId.trim(), department: payload.department.trim(), batch: payload.batch.trim(), semester: payload.semester?.trim() } }, roles: { create: { role: Role.STUDENT } } } });
	const otp = await issueOtp({ userId: user.id, email, type: "EMAIL_VERIFICATION" });
	await sendMail(email, "CampusOS Email Verification", "registration-user-otp.ejs", { name: user.name, otp: otp.raw, expirationMinutes: 10 });
};

const registerAlumni = async (payload: IRegisterAlumniPayload) => {
	assertPassword(payload.password);
	const email = payload.email.trim().toLowerCase();
	if (await prisma.user.findUnique({ where: { email } })) throw new AppError(httpStatus.CONFLICT, "Registration could not be completed.");
	const user = await prisma.user.create({ data: { name: payload.name.trim(), email, passwordHash: await hashPassword(payload.password), status: UserStatus.PENDING_VERIFICATION, alumniProfile: { create: { department: payload.department.trim(), graduationYear: Number(payload.graduationYear), studentId: payload.studentId?.trim(), currentCompany: payload.currentCompany?.trim(), designation: payload.designation?.trim(), linkedinUrl: payload.linkedinUrl?.trim() } }, roles: { create: { role: Role.ALUMNI } } } });
	const otp = await issueOtp({ userId: user.id, email, type: "EMAIL_VERIFICATION" });
	await sendMail(email, "CampusOS Email Verification", "registration-user-otp.ejs", { name: user.name, otp: otp.raw, expirationMinutes: 10 });
};

const verifyEmail = async (payload: IVerifyEmailPayload, meta?: { userAgent?: string; ipAddress?: string }) => {
	const email = payload.email.trim().toLowerCase();
	const token = await verifyOtp({ email, value: payload.otp.trim(), type: "EMAIL_VERIFICATION" });
	const user = await prisma.user.findUnique({ where: { id: token.userId ?? "" }, include: { roles: true } });
	if (!user) throw new AppError(httpStatus.BAD_REQUEST, "Invalid or expired verification code.");
	const roles = user.roles.map((item) => item.role as GlobalRole);
	const status = roles.includes("ALUMNI") || !isOfficialEmail(email) ? UserStatus.PENDING_APPROVAL : UserStatus.ACTIVE;
	await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date(), status } });
	if (status !== UserStatus.ACTIVE) return { user: publicUser({ ...user, status }), accessToken: null, refreshToken: null };
	return createAuthResult(user.id, false, meta);
};

const resendOtp = async (payload: { email: string; purpose?: "EMAIL_VERIFICATION" | "PASSWORD_RESET" }) => {
	const email = payload.email.trim().toLowerCase();
	const user = await prisma.user.findUnique({ where: { email } });
	if (user && (payload.purpose ?? "EMAIL_VERIFICATION") === "EMAIL_VERIFICATION" && !user.emailVerifiedAt) {
		const otp = await issueOtp({ userId: user.id, email, type: "EMAIL_VERIFICATION" });
		await sendMail(email, "CampusOS Email Verification", "registration-user-otp.ejs", { name: user.name, otp: otp.raw, expirationMinutes: 10 });
	} else if (user && payload.purpose === "PASSWORD_RESET") {
		const otp = await issueOtp({ userId: user.id, email, type: "PASSWORD_RESET" });
		await sendMail(email, "CampusOS Password Reset OTP", "forgot-password.ejs", { name: user.name, otp: otp.raw, expirationMinutes: 10 });
	}
};

const loginUser = async (payload: ILoginUserPayload & { rememberMe?: boolean }, meta?: { userAgent?: string; ipAddress?: string }) => {
	const email = payload.email.trim().toLowerCase();
	const user = await prisma.user.findUnique({ where: { email }, include: { roles: true } });
	if (!user || !user.passwordHash) throw new AppError(httpStatus.UNAUTHORIZED, "Invalid email or password.");
	assertCanLogin(user);
	if (!(await bcrypt.compare(payload.password, user.passwordHash))) throw new AppError(httpStatus.UNAUTHORIZED, "Invalid email or password.");
	return createAuthResult(user.id, Boolean(payload.rememberMe), meta);
};

const googleLogin = async (payload: IGoogleLoginPayload, meta?: { userAgent?: string; ipAddress?: string }) => {
	if (!config.google_client_id) throw new AppError(httpStatus.BAD_REQUEST, "Google login is not configured.");
	let googlePayload: TokenPayload | undefined;
	try { googlePayload = (await googleClient.verifyIdToken({ idToken: payload.idToken, audience: config.google_client_id })).getPayload(); } catch { throw new AppError(httpStatus.UNAUTHORIZED, "Invalid Google credential."); }
	if (!googlePayload?.email || !googlePayload.name) throw new AppError(httpStatus.UNAUTHORIZED, "Invalid Google credential.");
	const email = googlePayload.email.trim().toLowerCase();
	let user = await prisma.user.findUnique({ where: { googleId: googlePayload.sub }, include: { roles: true } });
	if (!user) {
		user = await prisma.user.findUnique({ where: { email }, include: { roles: true } });
		if (user) {
			if (!user.emailVerifiedAt || user.status !== UserStatus.ACTIVE) throw new AppError(httpStatus.UNAUTHORIZED, "Invalid Google credential.");
			user = await prisma.user.update({ where: { id: user.id }, data: { googleId: googlePayload.sub }, include: { roles: true } });
		} else {
			if (!isOfficialEmail(email)) throw new AppError(httpStatus.FORBIDDEN, "Use your official university email or email registration.");
			user = await prisma.user.create({ data: { name: googlePayload.name, email, googleId: googlePayload.sub, emailVerifiedAt: new Date(), status: UserStatus.ACTIVE, roles: { create: { role: Role.STUDENT } } }, include: { roles: true } });
		}
	}
	assertCanLogin(user);
	return createAuthResult(user.id, false, meta);
};

const refreshToken = async (token: string, meta?: { userAgent?: string; ipAddress?: string }) => {
	const rotated = await rotateRefresh(token, meta);
	return { accessToken: accessTokenFor(rotated.session.userId, rotated.session.id), refreshToken: rotated.refreshToken };
};

const getMe = async (userId: string) => {
	const user = await prisma.user.findUnique({ where: { id: userId }, include: safeUserInclude });
	if (!user || user.isDeleted) throw new AppError(httpStatus.NOT_FOUND, "User not found.");
	return toAuthMe(user);
};

const changePassword = async (userId: string, sessionId: string, payload: IChangePasswordPayload) => {
	assertPassword(payload.newPassword);
	const user = await prisma.user.findUnique({ where: { id: userId } });
	if (!user?.passwordHash || !(await bcrypt.compare(payload.currentPassword, user.passwordHash))) throw new AppError(httpStatus.UNAUTHORIZED, "Current password is incorrect.");
	await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(payload.newPassword) } });
	await prisma.session.updateMany({ where: { userId, id: { not: sessionId }, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: "PASSWORD_CHANGED" } });
};

const forgotPassword = async (payload: IForgotPasswordPayload) => {
	const user = await prisma.user.findUnique({ where: { email: payload.email.trim().toLowerCase() } });
	if (user && user.emailVerifiedAt && user.status === UserStatus.ACTIVE) {
		const otp = await issueOtp({ userId: user.id, email: user.email, type: "PASSWORD_RESET" });
		await sendMail(user.email, "CampusOS Password Reset OTP", "forgot-password.ejs", { name: user.name, otp: otp.raw, expirationMinutes: 10 });
	}
};

const resetPassword = async (payload: IResetPasswordPayload) => {
	assertPassword(payload.newPassword);
	const email = payload.email.trim().toLowerCase();
	const token = await verifyOtp({ email, value: payload.otp.trim(), type: "PASSWORD_RESET" });
	if (!token.userId) throw new AppError(httpStatus.BAD_REQUEST, "Invalid or expired reset code.");
	await prisma.user.update({ where: { id: token.userId }, data: { passwordHash: await hashPassword(payload.newPassword) } });
	await revokeAllSessions(token.userId, "PASSWORD_RESET");
};

const reviewAlumni = async (userId: string, payload: IReviewAlumniPayload, reviewerId: string) => {
	const status = payload.status === "ACTIVE" ? UserStatus.ACTIVE : UserStatus.REJECTED;
	const user = await prisma.user.update({ where: { id: userId }, data: { status }, include: { alumniProfile: true } });
	await prisma.auditLog.create({ data: { actorId: reviewerId, action: status === UserStatus.ACTIVE ? "USER_APPROVED" : "USER_REJECTED", targetType: "USER", targetId: userId, metadata: { reason: payload.reason } } });
	if (status !== UserStatus.ACTIVE) await revokeAllSessions(userId, "ADMIN_ACTION");
	return user;
};

const getAdminUsers = async (query: IAdminUsersQuery) => {
	const page = Math.max(Number(query.page) || 1, 1); const limit = Math.min(Math.max(Number(query.limit) || 10, 1), 100); const where = { isDeleted: false, ...(query.status ? { status: query.status } : {}) };
	const [data, total] = await Promise.all([prisma.user.findMany({ where, skip: (page - 1) * limit, take: limit, include: { roles: true }, orderBy: { createdAt: "desc" } }), prisma.user.count({ where })]);
	return { data: data.map((user) => ({ id: user.id, name: user.name, email: user.email, status: user.status, roles: user.roles.map((item) => item.role), createdAt: user.createdAt })), meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
};

const createInvite = (payload: { email: string; role: "TEACHER" | "MODERATOR" | "ADMIN"; profile?: Record<string, unknown> }, adminId: string) => issueInvite({ email: payload.email, intendedRole: payload.role as Role, payload: payload.profile, createdById: adminId });

const acceptInvite = async (rawToken: string, input: { name: string; password: string; profile?: Record<string, unknown> }, meta?: { userAgent?: string; ipAddress?: string }) => {
	assertPassword(input.password);
	const { consumeInvite } = await import("./token.service");
	const invite = await consumeInvite(rawToken);
	if (!invite.intendedRole || await prisma.user.findUnique({ where: { email: invite.email } })) throw new AppError(httpStatus.CONFLICT, "Invitation cannot be accepted.");
	const profile = (invite.payload ?? {}) as Record<string, unknown>;
	const merged = { ...profile, ...(input.profile ?? {}) };
	const user = await prisma.user.create({ data: { name: input.name.trim(), email: invite.email, passwordHash: await hashPassword(input.password), emailVerifiedAt: new Date(), status: UserStatus.ACTIVE, roles: { create: { role: invite.intendedRole } }, ...(invite.intendedRole === Role.TEACHER ? { teacherProfile: { create: { employeeId: String(merged.employeeId ?? "").trim() || null, department: String(merged.department ?? "").trim(), designation: String(merged.designation ?? "").trim(), specialization: Array.isArray(merged.specialization) ? merged.specialization.map(String) : [], officeRoom: merged.officeRoom ? String(merged.officeRoom) : null } } } : {}) } });
	return createAuthResult(user.id, false, meta);
};

export const AuthService = { registerStudent, registerAlumni, verifyEmail, resendOtp, loginUser, googleLogin, refreshToken, getMe, changePassword, forgotPassword, resetPassword, reviewAlumni, getAdminUsers, createInvite, acceptInvite, revokeSession, revokeSessionByRefresh, revokeAllSessions, getEffectivePermissions };
