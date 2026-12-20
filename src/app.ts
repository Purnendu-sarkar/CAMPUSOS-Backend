import cookieParser from "cookie-parser";
import cors from "cors";
import express, {
	type Application,
	type Request,
	type Response,
} from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import httpStatus from "http-status";
import config from "./app/config";
import { globalErrorHandler } from "./app/middleware/globalErrorHandler";
import { notFound } from "./app/middleware/notFound";
import { originCheck } from "./app/middleware/originCheck";
import { AuthRoutes } from "./app/module/auth/auth.route";
import { UserRoutes } from "./app/module/user/user.route";
import { ClubRoutes } from "./app/module/club/club.route";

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

const authRateLimiter = rateLimit({
	windowMs: 15 * 60 * 1000,
	max: 60,
	standardHeaders: true,
	legacyHeaders: false,
	message: {
		success: false,
		statusCode: httpStatus.TOO_MANY_REQUESTS,
		message: "Too many authentication requests. Please try again later.",
	},
});

app.use("/api/v1/auth", authRateLimiter, AuthRoutes);
app.use("/api/v1/user", UserRoutes);
app.use("/api/v1/clubs", ClubRoutes);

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
