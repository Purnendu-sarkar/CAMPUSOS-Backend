import app from "./app";
import config from "./app/config";
import { transporter } from "./app/lib/nodemailer";
import { prisma } from "./app/lib/prisma";

const PORT = config.port;

const main = async () => {
	try {
		await prisma.$connect();
		console.log("Connected to the database successfully.");

		if (config.smtp_user && config.smtp_password && config.email_sender) {
			try {
				await transporter.verify();
				console.log("Nodemailer Connected Successfully.");
			} catch {
				console.warn("SMTP is configured but unavailable; email delivery will be attempted and failures will be logged.");
			}
		} else {
			console.warn("SMTP is not configured; email delivery is disabled for this local startup.");
		}
		app.listen(PORT, () => {
			console.log(`Server is running on port ${PORT}`);
		});
	} catch (error) {
		console.error("Error starting the server:", error);
		await prisma.$disconnect();
		process.exit(1);
	}
};

main();
