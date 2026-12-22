import { z } from "zod";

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

const AcceptInviteZodSchema = z.object({
	token: z.string().min(43),
	email: z.email(),
	name: z.string().trim().min(2).max(100),
	password: strongPasswordSchema,
	profile: z.record(z.string(), z.unknown()).optional(),
}).strict();

const InvitePreviewZodSchema = z.object({
	token: z.string().min(43).max(128).regex(/^[A-Za-z0-9_-]+$/, "Invitation token format is invalid."),
}).strict();

export const AuthValidation = {
	StudentRegistrationZodSchema,
	AlumniRegistrationZodSchema,
	VerifyEmailZodSchema,
	ResendOtpZodSchema,
	LoginZodSchema,
	GoogleLoginZodSchema,
	ChangePasswordZodSchema,
	ForgotPasswordZodSchema,
	ResetPasswordZodSchema,
	AcceptInviteZodSchema,
	InvitePreviewZodSchema,
};
