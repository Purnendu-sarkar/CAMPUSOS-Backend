import type { NextFunction, Request, Response } from "express";
import type { z } from "zod";
import { catchAsync } from "../utils/catchAsync";

export const validateRequestParts = (schemas: { body?: z.ZodTypeAny; query?: z.ZodTypeAny; params?: z.ZodTypeAny }) => catchAsync(async (req: Request, _res: Response, next: NextFunction) => {
	if (schemas.body) req.body = await schemas.body.parseAsync(req.body ?? {});
	if (schemas.query) req.query = await schemas.query.parseAsync(req.query ?? {}) as typeof req.query;
	if (schemas.params) req.params = await schemas.params.parseAsync(req.params ?? {}) as typeof req.params;
	next();
});
