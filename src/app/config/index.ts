import dotenv from "dotenv";
import path from "node:path";
import { EnvSchema } from "./env";

dotenv.config({ path: path.join(process.cwd(), ".env") });

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
	const names = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
	throw new Error(`Invalid or missing environment variable names: ${names}`);
}

const env = parsed.data;

export default {
	node_env: env.NODE_ENV,
	port: env.PORT,
	database_url: env.DATABASE_URL,
	backend_url: env.BACKEND_URL,
	frontend_url: env.FRONTEND_URL[0],
	frontend_origins: env.FRONTEND_URL,
	jwt_access_secret: env.JWT_ACCESS_SECRET,
	auth_token_pepper: env.AUTH_TOKEN_PEPPER,
	google_client_id: env.GOOGLE_CLIENT_ID,
	super_admin_name: env.SUPER_ADMIN_NAME,
	super_admin_email: env.SUPER_ADMIN_EMAIL,
	super_admin_password: env.SUPER_ADMIN_PASSWORD,
	official_email_domains: env.OFFICIAL_EMAIL_DOMAINS,
	seed_demo_users: env.SEED_DEMO_USERS,
	smtp_user: env.SMTP_USER,
	smtp_password: env.SMTP_PASSWORD,
	email_sender: env.EMAIL_SENDER,
	cloudinary_cloud_name: env.CLOUDINARY_CLOUD_NAME,
	cloudinary_api_key: env.CLOUDINARY_API_KEY,
	cloudinary_api_secret: env.CLOUDINARY_API_SECRET,
};
