import cookieParser from "cookie-parser";
import cors from "cors";
import express, {
	type Application,
	type Request,
	type Response,
} from "express";
import helmet from "helmet";
import httpStatus from "http-status";
import config from "./app/config";
import { globalErrorHandler } from "./app/middleware/globalErrorHandler";
import { notFound } from "./app/middleware/notFound";
import { originCheck } from "./app/middleware/originCheck";
import { AuthRoutes } from "./app/module/auth/auth.route";
import { UserRoutes } from "./app/module/user/user.route";
import { ClubAdminRoutes, ClubRoutes } from "./app/module/club/club.route";
import { AdminRoutes } from "./app/module/admin/admin.route";

const app: Application = express();

app.use(helmet());

app.use(
	cors({
		origin: (origin, callback) => {
			const allowed = config.frontend_url.split(",").map((item) => item.trim());
			if (!origin || allowed.includes(origin)) return callback(null, true);
			return callback(new Error("CORS origin is not allowed"));
		},
		credentials: true,
	}),
);

app.use(originCheck);

// Enable URL-encoded form data parsing
app.use(express.urlencoded({ extended: true, limit: "100kb" }));

// Middleware to parse JSON bodies
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());

app.use("/api/v1/auth", AuthRoutes);
app.use("/api/v1/user", UserRoutes);
app.use("/api/v1/clubs", ClubRoutes);
app.use("/api/v1/admin/clubs", ClubAdminRoutes);
app.use("/api/v1/admin", AdminRoutes);

// Basic route
app.get("/", async (_req: Request, res: Response) => {
	res.status(httpStatus.OK).json({
		success: true,
		message: "Welcome to CampusOS Backend",
	});
});

app.use(globalErrorHandler);
app.use(notFound);

export default app;
