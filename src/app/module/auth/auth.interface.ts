import type { Role, UserStatus } from "../../../generated/prisma/enums";

export interface IRequestUser {
	userId: string;
	email: string;
	name: string;
	role: Role;
}

export interface IRegisterStudentPayload {
	name: string;
	email: string;
	password: string;
	studentId: string;
	department: string;
	batch: string;
	semester?: string;
}

export interface IRegisterAlumniPayload {
	name: string;
	email: string;
	password: string;
	department: string;
	graduationYear: number;
	studentId?: string;
	currentCompany?: string;
	designation?: string;
	linkedinUrl?: string;
}

export interface IVerifyEmailPayload {
	email: string;
	otp: string;
}

export interface IResendOtpPayload {
	email: string;
	type?: "REGISTRATION" | "FORGOT_PASSWORD";
}

export interface ILoginUserPayload {
	email: string;
	password: string;
}

export interface IGoogleLoginPayload {
	idToken: string;
}

export interface ITeacherProfileInput {
	employeeId?: string;
	department: string;
	designation: string;
	specialization?: string[];
	officeRoom?: string;
	bio?: string;
}

export interface IAdminCreateUserPayload {
	name: string;
	email: string;
	role: "TEACHER" | "CLUB_ADMIN" | "MODERATOR" | "UNIVERSITY_ADMIN";
	teacherProfile?: ITeacherProfileInput;
}

export interface IReviewAlumniPayload {
	status: "ACTIVE" | "BLOCKED";
	reason?: string;
}

export interface IAdminUsersQuery {
	page?: number;
	limit?: number;
	role?: Role;
	status?: UserStatus;
	searchTerm?: string;
	sortBy?: "createdAt" | "name" | "email";
	sortOrder?: "asc" | "desc";
}

export interface IChangePasswordPayload {
	oldPassword: string;
	newPassword: string;
}

export interface IForgotPasswordPayload {
	email: string;
}

export interface IResetPasswordPayload {
	email: string;
	otp: string;
	newPassword: string;
}
