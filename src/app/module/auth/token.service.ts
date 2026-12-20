import crypto from "node:crypto";
import httpStatus from "http-status";
import { AuthTokenType, type Role } from "../../../generated/prisma/enums";
import type { Prisma } from "../../../generated/prisma/client";
import config from "../../config";
import { AppError } from "../../errors/AppError";
import { prisma } from "../../lib/prisma";
import { AUTH_LIFETIMES } from "./auth.constants";

const hashToken = (raw: string) =>
	crypto.createHmac("sha256", config.auth_token_pepper).update(raw).digest("hex");

const createRaw = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");

export const issueOtp = async (input: {
	userId: string;
	email: string;
	type: "EMAIL_VERIFICATION" | "PASSWORD_RESET";
}) => {
	const type = input.type === "EMAIL_VERIFICATION" ? AuthTokenType.EMAIL_VERIFICATION : AuthTokenType.PASSWORD_RESET;
	const now = new Date();
	const recent = await prisma.authToken.count({
		where: { email: input.email, type, createdAt: { gte: new Date(now.getTime() - 60 * 60 * 1000) } },
	});
	if (recent >= AUTH_LIFETIMES.maxOtpResendsPerHour) throw new AppError(httpStatus.TOO_MANY_REQUESTS, "Please try again later.");
	const latest = await prisma.authToken.findFirst({ where: { email: input.email, type }, orderBy: { createdAt: "desc" } });
	if (latest && latest.createdAt.getTime() > now.getTime() - AUTH_LIFETIMES.otpCooldownSeconds * 1000) {
		throw new AppError(httpStatus.TOO_MANY_REQUESTS, "Please wait before requesting another code.");
	}
	const raw = crypto.randomInt(100000, 1000000).toString();
	const tokenHash = hashToken(raw);
	const expiresAt = new Date(now.getTime() + AUTH_LIFETIMES.otpSeconds * 1000);
	await prisma.authToken.updateMany({
		where: { email: input.email, type, consumedAt: null },
		data: { consumedAt: new Date() },
	});
	await prisma.authToken.create({
		data: { userId: input.userId, email: input.email, type, tokenHash, expiresAt },
	});
	return { raw, expiresAt };
};

export const verifyOtp = async (input: {
	email: string;
	value: string;
	type: "EMAIL_VERIFICATION" | "PASSWORD_RESET";
}) => {
	const type = input.type === "EMAIL_VERIFICATION" ? AuthTokenType.EMAIL_VERIFICATION : AuthTokenType.PASSWORD_RESET;
	const token = await prisma.authToken.findFirst({
		where: { email: input.email, type, consumedAt: null },
		orderBy: { createdAt: "desc" },
	});
	if (!token || token.expiresAt <= new Date() || token.attempts >= AUTH_LIFETIMES.maxOtpAttempts) {
		throw new AppError(httpStatus.BAD_REQUEST, "Invalid or expired verification code.");
	}
	if (token.tokenHash !== hashToken(input.value)) {
		const attempts = token.attempts + 1;
		await prisma.authToken.update({
			where: { id: token.id },
			data: { attempts, ...(attempts >= AUTH_LIFETIMES.maxOtpAttempts ? { consumedAt: new Date() } : {}) },
		});
		throw new AppError(httpStatus.BAD_REQUEST, "Invalid or expired verification code.");
	}
	await prisma.authToken.update({ where: { id: token.id }, data: { consumedAt: new Date() } });
	return token;
};

export const issueInvite = async (input: {
	email: string;
	intendedRole: Role;
	payload?: Record<string, unknown>;
	createdById: string;
}) => {
	const raw = createRaw();
	await prisma.authToken.create({
		data: {
			email: input.email.trim().toLowerCase(),
			type: AuthTokenType.INVITE,
			intendedRole: input.intendedRole,
			tokenHash: hashToken(raw),
			payload: input.payload as Prisma.InputJsonValue,
			createdById: input.createdById,
			expiresAt: new Date(Date.now() + AUTH_LIFETIMES.inviteSeconds * 1000),
		},
	});
	return raw;
};

export const consumeInvite = async (raw: string, expectedEmail?: string) => {
	const token = await prisma.authToken.findFirst({
		where: { tokenHash: hashToken(raw), type: AuthTokenType.INVITE, consumedAt: null },
	});
	if (!token || token.expiresAt <= new Date() || expectedEmail && token.email !== expectedEmail.trim().toLowerCase()) {
		throw new AppError(httpStatus.BAD_REQUEST, "Invalid or expired invitation.");
	}
	await prisma.authToken.update({ where: { id: token.id }, data: { consumedAt: new Date() } });
	return token;
};

export const previewInvite = async (raw: string) => {
	const token = await prisma.authToken.findFirst({ where: { tokenHash: hashToken(raw), type: AuthTokenType.INVITE, consumedAt: null } });
	if (!token || token.expiresAt <= new Date()) throw new AppError(httpStatus.BAD_REQUEST, "Invalid or expired invitation.");
	return { email: token.email, role: token.intendedRole, expiresAt: token.expiresAt };
};

export const tokenUtils = { hashToken, createRaw };
