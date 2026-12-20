import type { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import config from "../config";
import { AppError } from "../errors/AppError";
import { originIsAllowedFor } from "./originPolicy";

export const allowedFrontendOrigins = () => config.frontend_url.split(",").map((value) => value.trim()).filter(Boolean);
export const originIsAllowed = (source: string | undefined) => {
	return originIsAllowedFor(source, allowedFrontendOrigins());
};
export const originCheck = (req: Request, _res: Response, next: NextFunction) => {
	if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
	const source = req.get("origin") ?? req.get("referer");
	if (!originIsAllowed(source)) throw new AppError(httpStatus.FORBIDDEN, "Origin is not allowed.");
	next();
};
