import bcrypt from "bcryptjs";
import { Role, UserStatus } from "../../generated/prisma/enums";
import config from "../config";
import { prisma } from "../lib/prisma";

export const seedSuperAdmin = async () => {
	try {
		const name = config.super_admin_name;
		const email = config.super_admin_email?.trim().toLowerCase();
		const password = config.super_admin_password;

		if (!name || !email || !password) {
			throw new Error(
				"Super Admin Name, Email, or Password Missing In Env File!",
			);
		}

		const saltRounds = Number(config.bcrypt_salt_rounds) || 10;
		const hashedPassword = await bcrypt.hash(password, saltRounds);

		const superAdmin = await prisma.user.upsert({
			where: { email },
			update: {
				role: Role.UNIVERSITY_ADMIN,
				isVerified: true,
				status: UserStatus.ACTIVE,
				needPasswordChange: false,
			},
			create: {
				name,
				email,
				password: hashedPassword,
				role: Role.UNIVERSITY_ADMIN,
				status: UserStatus.ACTIVE,
				isVerified: true,
				needPasswordChange: false,
			},
			omit: {
				password: true,
			},
		});

		console.log("University Admin Synced:", superAdmin.email);
	} catch (error) {
		console.error("Error Seeding University Admin:", error);
	}
};
