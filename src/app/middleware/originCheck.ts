import type { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import config from "../config";
import { AppError } from "../errors/AppError";

export const originCheck = (req: Request, _res: Response, next: NextFunction) => {
	if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
	const source = req.get("origin") ?? req.get("referer");
	if (source && !source.startsWith(config.frontend_url)) throw new AppError(httpStatus.FORBIDDEN, "Origin is not allowed.");
	next();
};
