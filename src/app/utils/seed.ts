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

		const hashedPassword = await bcrypt.hash(password, 12);

		const superAdmin = await prisma.user.upsert({
			where: { email },
			update: {
				emailVerifiedAt: new Date(),
				status: UserStatus.ACTIVE,
			},
			create: {
				name,
				email,
				passwordHash: hashedPassword,
				status: UserStatus.ACTIVE,
				emailVerifiedAt: new Date(),
				roles: { create: { role: Role.ADMIN } },
			},
		});
		await prisma.userRole.upsert({
			where: { userId_role: { userId: superAdmin.id, role: Role.ADMIN } },
			update: {},
			create: { userId: superAdmin.id, role: Role.ADMIN },
		});

		console.log("University Admin Synced:", superAdmin.email);
	} catch (error) {
		console.error("Error Seeding University Admin:", error);
	}
};
