import bcrypt from "bcryptjs";
import crypto from "crypto";
import ejs from "ejs";
import type { TokenPayload } from "google-auth-library";
import httpStatus from "http-status";
import type { JwtPayload, SignOptions } from "jsonwebtoken";
import path from "path";
import {
	AuthProvider,
	Role,
	UserStatus,
} from "../../../generated/prisma/enums";
import config from "../../config";
import { AppError } from "../../errors/AppError";
import { googleClient } from "../../lib/googleAuth";
import { transporter } from "../../lib/nodemailer";
import { prisma } from "../../lib/prisma";
import { redisClient } from "../../lib/redis";
import { jwtUtils } from "../../utils/jwt";
import type {
	IAdminCreateUserPayload,
	IAdminUsersQuery,
	IChangePasswordPayload,
	IForgotPasswordPayload,
	IGoogleLoginPayload,
	ILoginUserPayload,
	IRegisterAlumniPayload,
	IRegisterStudentPayload,
	IRequestUser,
	IResendOtpPayload,
	IResetPasswordPayload,
	IReviewAlumniPayload,
	IVerifyEmailPayload,
} from "./auth.interface";

const OTP_TTL_SECONDS = 10 * 60;
const OTP_COOLDOWN_SECONDS = 60;

type PendingRegistrationPayload =
	| {
			regType: "STUDENT";
			name: string;
			email: string;
			password: string;
			studentId: string;
			department: string;
			batch: string;
			semester?: string;
	  }
	| {
			regType: "ALUMNI";
			name: string;
			email: string;
			password: string;
			department: string;
			graduationYear: number;
			studentId?: string;
			currentCompany?: string;
			designation?: string;
			linkedinUrl?: string;
	  };

const regOtpKey = (email: string) => `auth:registration-otp:${email}`;
const regDataKey = (email: string) => `auth:registration-data:${email}`;
const forgotOtpKey = (email: string) => `forgot-password-otp:${email}`;
const otpCooldownKey = (email: string) => `auth:otp-cooldown:${email}`;

const getSaltRounds = () => Number(config.bcrypt_salt_rounds) || 10;

const issueTokens = (user: {
	id: string;
	name: string;
	email: string;
	role: Role;
}) => {
	const jwtPayload = {
		userId: user.id,
		name: user.name,
		email: user.email,
		role: user.role,
	};

	const accessToken = jwtUtils.createToken(
		jwtPayload,
		config.jwt_access_secret,
		config.jwt_access_expires_in as SignOptions,
	);

	const refreshToken = jwtUtils.createToken(
		jwtPayload,
		config.jwt_refresh_secret,
		config.jwt_refresh_expires_in as SignOptions,
	);

	return { accessToken, refreshToken };
};

const renderAndSendEmail = async (
	to: string,
	subject: string,
	templateFile: string,
	templateData: Record<string, unknown>,
) => {
	const templatePath = path.join(
		process.cwd(),
		"src/app/templates",
		templateFile,
	);
	const html = await ejs.renderFile(templatePath, templateData);

	await transporter.sendMail({
		from: config.email_sender,
		to,
		subject,
		html,
	});
};

const assertUserCanAuthenticate = (user: {
	isDeleted: boolean;
	status: UserStatus;
	isVerified: boolean;
}) => {
	if (user.isDeleted) {
		throw new AppError(httpStatus.NOT_FOUND, "User account does not exist.");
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
	if (!user.isVerified) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"Email not verified. Please verify your email first.",
		);
	}
};

const generateTemporaryPassword = () => {
	const randomPart = crypto.randomBytes(6).toString("base64url");
	return `Cam#${randomPart}9a`;
};

const stagePendingRegistration = async (
	email: string,
	name: string,
	pendingData: PendingRegistrationPayload,
) => {
	const otp = crypto.randomInt(100000, 1000000).toString();

	await redisClient.set(regOtpKey(email), otp, {
		expiration: { type: "EX", value: OTP_TTL_SECONDS },
	});

	await redisClient.set(regDataKey(email), JSON.stringify(pendingData), {
		expiration: { type: "EX", value: OTP_TTL_SECONDS },
	});

	await redisClient.set(otpCooldownKey(email), "1", {
		expiration: { type: "EX", value: OTP_COOLDOWN_SECONDS },
	});

	await renderAndSendEmail(
		email,
		"CampusOS Email Verification",
		"registration-user-otp.ejs",
		{
			name,
			email,
			otp,
			expirationMinutes: OTP_TTL_SECONDS / 60,
		},
	);
};

const registerStudent = async (payload: IRegisterStudentPayload) => {
	const email = payload.email.trim().toLowerCase();
	const studentId = payload.studentId.trim();

	const existingUser = await prisma.user.findUnique({ where: { email } });
	if (existingUser) {
		throw new AppError(
			httpStatus.CONFLICT,
			"A user with this email already exists.",
		);
	}

	const existingStudent = await prisma.studentProfile.findUnique({
		where: { studentId },
	});
	if (existingStudent) {
		throw new AppError(
			httpStatus.CONFLICT,
			"This Student ID is already registered.",
		);
	}

	const hashedPassword = await bcrypt.hash(payload.password, getSaltRounds());

	await stagePendingRegistration(email, payload.name.trim(), {
		regType: "STUDENT",
		name: payload.name.trim(),
		email,
		password: hashedPassword,
		studentId,
		department: payload.department.trim(),
		batch: payload.batch.trim(),
		semester: payload.semester?.trim(),
	});
};

const registerAlumni = async (payload: IRegisterAlumniPayload) => {
	const email = payload.email.trim().toLowerCase();

	const existingUser = await prisma.user.findUnique({ where: { email } });
	if (existingUser) {
		throw new AppError(
			httpStatus.CONFLICT,
			"A user with this email already exists.",
		);
	}

	const hashedPassword = await bcrypt.hash(payload.password, getSaltRounds());

	await stagePendingRegistration(email, payload.name.trim(), {
		regType: "ALUMNI",
		name: payload.name.trim(),
		email,
		password: hashedPassword,
		department: payload.department.trim(),
		graduationYear: Number(payload.graduationYear),
		studentId: payload.studentId?.trim() || undefined,
		currentCompany: payload.currentCompany?.trim() || undefined,
		designation: payload.designation?.trim() || undefined,
		linkedinUrl: payload.linkedinUrl?.trim() || undefined,
	});
};

const verifyEmail = async (payload: IVerifyEmailPayload) => {
	const email = payload.email.trim().toLowerCase();
	const otp = payload.otp.trim();

	const existingUser = await prisma.user.findUnique({ where: { email } });
	if (existingUser) {
		if (existingUser.isVerified) {
			throw new AppError(httpStatus.BAD_REQUEST, "Email is already verified.");
		}
		throw new AppError(
			httpStatus.CONFLICT,
			"An account with this email already exists.",
		);
	}

	const storedOtp = await redisClient.get(regOtpKey(email));
	if (!storedOtp) {
		throw new AppError(httpStatus.BAD_REQUEST, "OTP has expired or is invalid.");
	}
	if (storedOtp !== otp) {
		throw new AppError(httpStatus.BAD_REQUEST, "OTP does not match.");
	}

	const rawData = await redisClient.get(regDataKey(email));
	if (!rawData) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Registration session expired. Please register again.",
		);
	}

	const pending: PendingRegistrationPayload = JSON.parse(rawData);

	const createdUser = await prisma.$transaction(async (tx) => {
		if (pending.regType === "STUDENT") {
			return tx.user.create({
				data: {
					name: pending.name,
					email: pending.email,
					password: pending.password,
					role: Role.STUDENT,
					status: UserStatus.ACTIVE,
					authProvider: AuthProvider.CREDENTIALS,
					isVerified: true,
					studentProfile: {
						create: {
							studentId: pending.studentId,
							department: pending.department,
							batch: pending.batch,
							semester: pending.semester,
						},
					},
				},
				omit: { password: true },
				include: { studentProfile: true },
			});
		}

		return tx.user.create({
			data: {
				name: pending.name,
				email: pending.email,
				password: pending.password,
				role: Role.ALUMNI,
				status: UserStatus.PENDING_APPROVAL,
				authProvider: AuthProvider.CREDENTIALS,
				isVerified: true,
				alumniProfile: {
					create: {
						department: pending.department,
						graduationYear: pending.graduationYear,
						studentId: pending.studentId,
						currentCompany: pending.currentCompany,
						designation: pending.designation,
						linkedinUrl: pending.linkedinUrl,
					},
				},
			},
			omit: { password: true },
			include: { alumniProfile: true },
		});
	});

	await redisClient.del([regOtpKey(email), regDataKey(email)]);

	const isPendingApproval = createdUser.status === UserStatus.PENDING_APPROVAL;

	await renderAndSendEmail(
		email,
		isPendingApproval
			? "CampusOS Email Verified — Pending Admin Approval"
			: "Welcome to CampusOS",
		"welcome-email.ejs",
		{
			name: createdUser.name,
			isPendingApproval,
		},
	);

	const { accessToken, refreshToken } = issueTokens(createdUser);

	return {
		user: createdUser,
		accessToken,
		refreshToken,
	};
};

const resendOtp = async (payload: IResendOtpPayload) => {
	const email = payload.email.trim().toLowerCase();

	const cooldown = await redisClient.get(otpCooldownKey(email));
	if (cooldown) {
		throw new AppError(
			httpStatus.TOO_MANY_REQUESTS,
			"Please wait 60 seconds before requesting another OTP.",
		);
	}

	const rawRegData = await redisClient.get(regDataKey(email));
	const isForgot =
		payload.type === "FORGOT_PASSWORD" ||
		(!rawRegData && (await redisClient.exists(forgotOtpKey(email))));

	if (isForgot) {
		const user = await prisma.user.findUnique({ where: { email } });
		if (!user) {
			throw new AppError(httpStatus.NOT_FOUND, "User does not exist.");
		}
		assertUserCanAuthenticate(user);

		const otp = crypto.randomInt(100000, 1000000).toString();
		await redisClient.set(forgotOtpKey(email), otp, {
			expiration: { type: "EX", value: OTP_TTL_SECONDS },
		});
		await redisClient.set(otpCooldownKey(email), "1", {
			expiration: { type: "EX", value: OTP_COOLDOWN_SECONDS },
		});

		await renderAndSendEmail(
			email,
			"CampusOS Password Reset OTP",
			"forgot-password.ejs",
			{
				name: user.name,
				otp,
				expirationMinutes: OTP_TTL_SECONDS / 60,
			},
		);
		return;
	}

	if (!rawRegData) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"No pending verification found for this email. Please register again.",
		);
	}

	const pending: PendingRegistrationPayload = JSON.parse(rawRegData);
	await stagePendingRegistration(email, pending.name, pending);
};

const adminCreateUser = async (payload: IAdminCreateUserPayload) => {
	const email = payload.email.trim().toLowerCase();

	const existingUser = await prisma.user.findUnique({ where: { email } });
	if (existingUser) {
		throw new AppError(
			httpStatus.CONFLICT,
			"A user with this email already exists.",
		);
	}

	if (payload.role === Role.TEACHER && payload.teacherProfile?.employeeId) {
		const existingTeacher = await prisma.teacherProfile.findUnique({
			where: { employeeId: payload.teacherProfile.employeeId.trim() },
		});
		if (existingTeacher) {
			throw new AppError(
				httpStatus.CONFLICT,
				"A teacher with this Employee ID already exists.",
			);
		}
	}

	const temporaryPassword = generateTemporaryPassword();
	const hashedPassword = await bcrypt.hash(temporaryPassword, getSaltRounds());

	const createdUser = await prisma.$transaction(async (tx) => {
		return tx.user.create({
			data: {
				name: payload.name.trim(),
				email,
				password: hashedPassword,
				role: payload.role,
				status: UserStatus.ACTIVE,
				authProvider: AuthProvider.CREDENTIALS,
				isVerified: true,
				needPasswordChange: true,
				...(payload.role === Role.TEACHER && payload.teacherProfile
					? {
							teacherProfile: {
								create: {
									employeeId: payload.teacherProfile.employeeId?.trim() || null,
									department: payload.teacherProfile.department.trim(),
									designation: payload.teacherProfile.designation.trim(),
									specialization: payload.teacherProfile.specialization ?? [],
									officeRoom: payload.teacherProfile.officeRoom?.trim() || null,
									bio: payload.teacherProfile.bio?.trim() || null,
								},
							},
						}
					: {}),
			},
			omit: { password: true },
			include: { teacherProfile: true },
		});
	});

	const loginUrl = `${config.frontend_url || "http://localhost:3000"}/login`;

	await renderAndSendEmail(
		email,
		"Your CampusOS Staff Account Credentials",
		"staff-invite-email.ejs",
		{
			name: createdUser.name,
			email: createdUser.email,
			role: createdUser.role.replace("_", " "),
			temporaryPassword,
			loginUrl,
		},
	);

	return createdUser;
};

const reviewAlumni = async (
	userId: string,
	payload: IReviewAlumniPayload,
	reviewer: IRequestUser,
) => {
	const alumniUser = await prisma.user.findUnique({
		where: { id: userId },
		include: { alumniProfile: true },
	});

	if (!alumniUser || alumniUser.isDeleted) {
		throw new AppError(httpStatus.NOT_FOUND, "Alumni user not found.");
	}
	if (alumniUser.role !== Role.ALUMNI) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"This user is not an Alumni account.",
		);
	}
	if (alumniUser.status !== UserStatus.PENDING_APPROVAL) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`Alumni account is already ${alumniUser.status}.`,
		);
	}

	const isApproved = payload.status === UserStatus.ACTIVE;

	const updatedUser = await prisma.$transaction(async (tx) => {
		const updated = await tx.user.update({
			where: { id: userId },
			data: { status: payload.status },
			omit: { password: true },
			include: { alumniProfile: true },
		});

		if (isApproved && alumniUser.alumniProfile) {
			await tx.alumniProfile.update({
				where: { userId },
				data: {
					approvedById: reviewer.userId,
					approvedAt: new Date(),
				},
			});
		}

		return updated;
	});

	await renderAndSendEmail(
		alumniUser.email,
		isApproved
			? "CampusOS Alumni Account Approved"
			: "CampusOS Alumni Application Update",
		"alumni-review-email.ejs",
		{
			name: alumniUser.name,
			approved: isApproved,
			reason: payload.reason,
		},
	);

	return updatedUser;
};

const getAdminUsers = async (query: IAdminUsersQuery) => {
	const page = Math.max(Number(query.page) || 1, 1);
	const limit = Math.min(Math.max(Number(query.limit) || 10, 1), 100);
	const skip = (page - 1) * limit;
	const sortBy = query.sortBy || "createdAt";
	const sortOrder = query.sortOrder === "asc" ? "asc" : "desc";

	const where = {
		isDeleted: false,
		...(query.role ? { role: query.role } : {}),
		...(query.status ? { status: query.status } : {}),
		...(query.searchTerm
			? {
					OR: [
						{
							name: {
								contains: query.searchTerm.trim(),
								mode: "insensitive" as const,
							},
						},
						{
							email: {
								contains: query.searchTerm.trim(),
								mode: "insensitive" as const,
							},
						},
					],
				}
			: {}),
	};

	const [data, total] = await Promise.all([
		prisma.user.findMany({
			where,
			skip,
			take: limit,
			orderBy: { [sortBy]: sortOrder },
			omit: { password: true },
			include: {
				studentProfile: true,
				teacherProfile: true,
				alumniProfile: true,
			},
		}),
		prisma.user.count({ where }),
	]);

	return {
		data,
		meta: {
			page,
			limit,
			total,
			totalPages: Math.ceil(total / limit),
		},
	};
};

const loginUser = async (payload: ILoginUserPayload) => {
	const email = payload.email.trim().toLowerCase();

	const user = await prisma.user.findUnique({ where: { email } });
	if (!user) {
		throw new AppError(httpStatus.UNAUTHORIZED, "Invalid email or password.");
	}

	assertUserCanAuthenticate(user);

	if (!user.password && user.googleId) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"This account is registered with Google. Please continue with Google Sign-In.",
		);
	}

	const isPasswordMatched = await bcrypt.compare(
		payload.password,
		user.password as string,
	);
	if (!isPasswordMatched) {
		throw new AppError(httpStatus.UNAUTHORIZED, "Invalid email or password.");
	}

	const { accessToken, refreshToken } = issueTokens(user);

	return {
		accessToken,
		refreshToken,
		user: {
			id: user.id,
			name: user.name,
			email: user.email,
			role: user.role,
			status: user.status,
			needPasswordChange: user.needPasswordChange,
			imageUrl: user.imageUrl,
		},
	};
};

const googleLogin = async (payload: IGoogleLoginPayload) => {
	let googleIdTokenPayload: TokenPayload | undefined;
	try {
		const ticket = await googleClient.verifyIdToken({
			idToken: payload.idToken,
			audience: config.google_client_id,
		});
		googleIdTokenPayload = ticket.getPayload();
	} catch {
		throw new AppError(
			httpStatus.UNAUTHORIZED,
			"Invalid or expired Google ID token.",
		);
	}

	if (!googleIdTokenPayload?.email || !googleIdTokenPayload?.name) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Google account email and name are required.",
		);
	}

	const email = googleIdTokenPayload.email.trim().toLowerCase();

	let user = await prisma.user.findUnique({
		where: { googleId: googleIdTokenPayload.sub },
	});

	if (!user) {
		const existingByEmail = await prisma.user.findUnique({
			where: { email },
		});

		if (existingByEmail) {
			if (existingByEmail.isDeleted) {
				throw new AppError(httpStatus.NOT_FOUND, "User account does not exist.");
			}
			if (
				existingByEmail.status === UserStatus.BLOCKED ||
				existingByEmail.status === UserStatus.SUSPENDED
			) {
				throw new AppError(
					httpStatus.FORBIDDEN,
					`Your account is ${existingByEmail.status.toLowerCase()}.`,
				);
			}
			if (existingByEmail.role !== Role.STUDENT) {
				throw new AppError(
					httpStatus.FORBIDDEN,
					"Google login is available for Student accounts only.",
				);
			}

			user = await prisma.user.update({
				where: { id: existingByEmail.id },
				data: {
					googleId: googleIdTokenPayload.sub,
					isVerified: true,
					imageUrl: existingByEmail.imageUrl || googleIdTokenPayload.picture || null,
				},
			});
		} else {
			user = await prisma.user.create({
				data: {
					name: googleIdTokenPayload.name,
					email,
					role: Role.STUDENT,
					status: UserStatus.ACTIVE,
					googleId: googleIdTokenPayload.sub,
					authProvider: AuthProvider.GOOGLE,
					isVerified: true,
					imageUrl: googleIdTokenPayload.picture || null,
				},
			});

			await renderAndSendEmail(email, "Welcome to CampusOS", "welcome-email.ejs", {
				name: user.name,
				isPendingApproval: false,
			});
		}
	}

	assertUserCanAuthenticate(user);

	const { accessToken, refreshToken } = issueTokens(user);

	return {
		accessToken,
		refreshToken,
		user: {
			id: user.id,
			name: user.name,
			email: user.email,
			role: user.role,
			status: user.status,
			needPasswordChange: user.needPasswordChange,
			imageUrl: user.imageUrl,
		},
	};
};

const refreshToken = async (token: string) => {
	const verified = jwtUtils.verifyToken(token, config.jwt_refresh_secret);

	if (!verified.success || !verified.data) {
		throw new AppError(
			httpStatus.UNAUTHORIZED,
			config.node_env === "development"
				? verified.error || "Invalid refresh token."
				: "Invalid refresh token.",
		);
	}

	const data = verified.data as JwtPayload;
	const user = await prisma.user.findUnique({ where: { id: data.userId } });

	if (!user) {
		throw new AppError(httpStatus.UNAUTHORIZED, "User not found.");
	}
	assertUserCanAuthenticate(user);

	return issueTokens(user);
};

const getMe = async (user: IRequestUser) => {
	const currentUser = await prisma.user.findUnique({
		where: { id: user.userId },
		include: {
			studentProfile: true,
			teacherProfile: true,
			alumniProfile: true,
		},
		omit: { password: true },
	});

	if (!currentUser || currentUser.isDeleted) {
		throw new AppError(httpStatus.NOT_FOUND, "User not found.");
	}

	return currentUser;
};

const changePassword = async (
	userId: string,
	payload: IChangePasswordPayload,
) => {
	const user = await prisma.user.findUnique({ where: { id: userId } });
	if (!user || user.isDeleted) {
		throw new AppError(httpStatus.NOT_FOUND, "User not found.");
	}

	if (!user.password) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Google-only accounts do not have a password set.",
		);
	}

	const isMatched = await bcrypt.compare(payload.oldPassword, user.password);
	if (!isMatched) {
		throw new AppError(
			httpStatus.UNAUTHORIZED,
			"Current password is incorrect.",
		);
	}

	const hashedPassword = await bcrypt.hash(
		payload.newPassword,
		getSaltRounds(),
	);

	await prisma.user.update({
		where: { id: userId },
		data: {
			password: hashedPassword,
			needPasswordChange: false,
		},
	});
};

const forgotPassword = async (payload: IForgotPasswordPayload) => {
	const email = payload.email.trim().toLowerCase();

	const user = await prisma.user.findUnique({ where: { email } });
	if (!user) {
		throw new AppError(httpStatus.NOT_FOUND, "User does not exist.");
	}

	assertUserCanAuthenticate(user);

	if (user.googleId && user.authProvider === AuthProvider.GOOGLE && !user.password) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"This account uses Google Sign-In.",
		);
	}

	const otp = crypto.randomInt(100000, 1000000).toString();
	await redisClient.set(forgotOtpKey(email), otp, {
		expiration: { type: "EX", value: OTP_TTL_SECONDS },
	});

	await renderAndSendEmail(
		email,
		"CampusOS Password Reset OTP",
		"forgot-password.ejs",
		{
			name: user.name,
			otp,
			expirationMinutes: OTP_TTL_SECONDS / 60,
		},
	);
};

const resetPassword = async (payload: IResetPasswordPayload) => {
	const email = payload.email.trim().toLowerCase();

	const user = await prisma.user.findUnique({ where: { email } });
	if (!user) {
		throw new AppError(httpStatus.NOT_FOUND, "User does not exist.");
	}

	assertUserCanAuthenticate(user);

	const storedOtp = await redisClient.get(forgotOtpKey(email));
	if (!storedOtp) {
		throw new AppError(httpStatus.BAD_REQUEST, "Invalid or expired OTP.");
	}
	if (storedOtp !== payload.otp.trim()) {
		throw new AppError(httpStatus.BAD_REQUEST, "OTP does not match.");
	}

	const hashedPassword = await bcrypt.hash(
		payload.newPassword,
		getSaltRounds(),
	);

	await prisma.user.update({
		where: { email },
		data: {
			password: hashedPassword,
			needPasswordChange: false,
		},
	});

	await redisClient.del([forgotOtpKey(email)]);

	await renderAndSendEmail(
		email,
		"CampusOS Password Changed Successfully",
		"reset-password-success.ejs",
		{ name: user.name },
	);
};

export const AuthService = {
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
	getMe,
	changePassword,
	forgotPassword,
	resetPassword,
};
