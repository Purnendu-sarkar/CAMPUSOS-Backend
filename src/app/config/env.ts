import { z } from "zod";

const optionalString = z.string().trim().optional().default("");

export const EnvSchema = z.object({
	NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
	PORT: z.coerce.number().int().positive().default(5000),
	DATABASE_URL: z.string().min(1),
	JWT_ACCESS_SECRET: z.string().min(32),
	AUTH_TOKEN_PEPPER: z.string().min(32),
	FRONTEND_URL: z.string().url(),
	BACKEND_URL: z.string().url().default("http://localhost:5000"),
	SMTP_USER: z.string().min(1),
	SMTP_PASSWORD: z.string().min(1),
	EMAIL_SENDER: z.string().min(1),
	CLOUDINARY_CLOUD_NAME: z.string().min(1),
	CLOUDINARY_API_KEY: z.string().min(1),
	CLOUDINARY_API_SECRET: z.string().min(1),
	GOOGLE_CLIENT_ID: optionalString,
	SUPER_ADMIN_NAME: optionalString,
	SUPER_ADMIN_EMAIL: optionalString,
	SUPER_ADMIN_PASSWORD: optionalString,
	OFFICIAL_EMAIL_DOMAINS: optionalString,
	SEED_DEMO_USERS: z.coerce.boolean().default(false),
});
