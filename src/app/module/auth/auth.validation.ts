import { z } from "zod";
import { Role, UserStatus } from "../../../generated/prisma/enums";

const strongPasswordSchema = z
	.string()
	.min(8, "Password must be at least 8 characters long.")
	.regex(/[a-z]/, "Password must contain at least 1 lowercase letter.")
	.regex(/[A-Z]/, "Password must contain at least 1 uppercase letter.")
	.regex(/[0-9]/, "Password must contain at least 1 number.")
	.regex(
		/[^A-Za-z0-9]/,
		"Password must contain at least 1 special character.",
	);

const StudentRegistrationZodSchema = z.object({
	name: z
		.string()
		.trim()
		.min(2, "Name must be at least 2 characters long.")
		.max(100, "Name cannot exceed 100 characters."),
	email: z.email("Please provide a valid email address."),
	password: strongPasswordSchema,
	studentId: z.string().trim().min(3, "Student ID is required."),
	department: z.string().trim().min(2, "Department is required."),
	batch: z.string().trim().min(1, "Batch is required."),
	semester: z.string().trim().optional(),
});

const AlumniRegistrationZodSchema = z.object({
	name: z
		.string()
		.trim()
		.min(2, "Name must be at least 2 characters long.")
		.max(100, "Name cannot exceed 100 characters."),
	email: z.email("Please provide a valid email address."),
	password: strongPasswordSchema,
	department: z.string().trim().min(2, "Department is required."),
	graduationYear: z.coerce
		.number()
		.int()
		.min(1950, "Graduation year must be valid.")
		.max(new Date().getFullYear() + 1, "Graduation year cannot be in the far future."),
	studentId: z.string().trim().optional(),
	currentCompany: z.string().trim().optional(),
	designation: z.string().trim().optional(),
	linkedinUrl: z.url("LinkedIn URL must be valid.").optional().or(z.literal("")),
});

const VerifyEmailZodSchema = z.object({
	email: z.email("Please provide a valid email address."),
	otp: z.string().trim().length(6, "OTP must be 6 digits."),
});

const ResendOtpZodSchema = z.object({
	email: z.email("Please provide a valid email address."),
	type: z.enum(["REGISTRATION", "FORGOT_PASSWORD"]).optional(),
});

const LoginZodSchema = z.object({
	email: z.email("Please provide a valid email address."),
	password: z.string().min(1, "Password is required."),
});

const GoogleLoginZodSchema = z.object({
	idToken: z.string().min(1, "Google ID token is required."),
});

const TeacherProfileInputZodSchema = z.object({
	employeeId: z.string().trim().optional(),
	department: z.string().trim().min(2, "Department is required."),
	designation: z.string().trim().min(2, "Designation is required."),
	specialization: z.array(z.string().trim()).optional(),
	officeRoom: z.string().trim().optional(),
	bio: z.string().trim().optional(),
});

const AdminCreateUserZodSchema = z
	.object({
		name: z
			.string()
			.trim()
			.min(2, "Name must be at least 2 characters long.")
			.max(100),
		email: z.email("Please provide a valid email address."),
		role: z.enum([
			Role.TEACHER,
			Role.CLUB_ADMIN,
			Role.MODERATOR,
			Role.UNIVERSITY_ADMIN,
		]),
		teacherProfile: TeacherProfileInputZodSchema.optional(),
	})
	.refine(
		(data) =>
			data.role !== Role.TEACHER ||
			(!!data.teacherProfile?.department && !!data.teacherProfile?.designation),
		{
			message:
				"Teacher profile with department and designation is required when creating a TEACHER.",
			path: ["teacherProfile"],
		},
	);

const ReviewAlumniZodSchema = z.object({
	status: z.enum([UserStatus.ACTIVE, UserStatus.BLOCKED]),
	reason: z.string().trim().max(500).optional(),
});

const ChangePasswordZodSchema = z.object({
	oldPassword: z.string().min(1, "Current password is required."),
	newPassword: strongPasswordSchema,
});

const ForgotPasswordZodSchema = z.object({
	email: z.email("Please provide a valid email address."),
});

const ResetPasswordZodSchema = z.object({
	email: z.email("Please provide a valid email address."),
	otp: z.string().trim().length(6, "OTP must be 6 digits."),
	newPassword: strongPasswordSchema,
});

export const AuthValidation = {
	StudentRegistrationZodSchema,
	AlumniRegistrationZodSchema,
	VerifyEmailZodSchema,
	ResendOtpZodSchema,
	LoginZodSchema,
	GoogleLoginZodSchema,
	AdminCreateUserZodSchema,
	ReviewAlumniZodSchema,
	ChangePasswordZodSchema,
	ForgotPasswordZodSchema,
	ResetPasswordZodSchema,
};
