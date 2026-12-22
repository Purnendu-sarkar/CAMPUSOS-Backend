import crypto from "node:crypto";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import type { Request } from "express";
import { AUTH_RATE_LIMITS } from "../module/auth/auth.constants";

const emailKey = (req: Request) => {
	const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
	return email ? crypto.createHash("sha256").update(email).digest("hex").slice(0, 16) : "none";
};

export const createAuthRateLimiter = (policy: keyof typeof AUTH_RATE_LIMITS, includeEmail = false) => rateLimit({
	windowMs: AUTH_RATE_LIMITS[policy].windowMs,
	max: AUTH_RATE_LIMITS[policy].max,
	standardHeaders: true,
	legacyHeaders: false,
	keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? "unknown")}:${includeEmail ? emailKey(req) : "ip"}`,
	message: { success: false, statusCode: 429, message: "Too many requests. Please try again later." },
});
