import { z } from "zod";
import { Role, UserStatus } from "../../../generated/prisma/enums";

const strongPasswordSchema = z
	.string()
	.min(10, "Password must be at least 10 characters long.")
	.refine((value) => Buffer.byteLength(value, "utf8") <= 72, "Password must be at most 72 bytes long.");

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
}).strict();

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
}).strict();

const VerifyEmailZodSchema = z.object({
	email: z.email("Please provide a valid email address."),
	otp: z.string().trim().regex(/^\d{6}$/, "OTP must be 6 digits."),
}).strict();

const ResendOtpZodSchema = z.object({
	email: z.email("Please provide a valid email address."),
	purpose: z.enum(["EMAIL_VERIFICATION", "PASSWORD_RESET"]).optional(),
}).strict();

const LoginZodSchema = z.object({
	email: z.email("Please provide a valid email address."),
	password: z.string().min(1, "Password is required."),
	rememberMe: z.boolean().optional(),
}).strict();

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
			Role.MODERATOR,
			Role.ADMIN,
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
	status: z.enum([UserStatus.ACTIVE, UserStatus.REJECTED]),
	reason: z.string().trim().max(500).optional(),
});

const ChangePasswordZodSchema = z.object({
	currentPassword: z.string().min(1, "Current password is required."),
	newPassword: strongPasswordSchema,
}).strict();

const ForgotPasswordZodSchema = z.object({
	email: z.email("Please provide a valid email address."),
});

const ResetPasswordZodSchema = z.object({
	email: z.email("Please provide a valid email address."),
	otp: z.string().trim().length(6, "OTP must be 6 digits."),
	newPassword: strongPasswordSchema,
}).strict();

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
