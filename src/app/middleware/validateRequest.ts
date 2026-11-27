import type { NextFunction, Request, Response } from "express";
import type { z } from "zod";
import { catchAsync } from "../utils/catchAsync";

export const validateRequest = (zodSchema: z.ZodTypeAny) => {
	return catchAsync(async (req: Request, _res: Response, next: NextFunction) => {
		const payload = req.body ?? {};
		const parsed = await zodSchema.parseAsync(payload);
		req.body = parsed;
		next();
	});
};
