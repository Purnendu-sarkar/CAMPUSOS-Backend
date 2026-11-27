import type { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import { ZodError } from "zod";
import { Prisma } from "../../generated/prisma/client";
import config from "../config";
import { AppError } from "../errors/AppError";

type TErrorSource = {
	path: string;
	message: string;
};

export const globalErrorHandler = (
	err: unknown,
	_req: Request,
	res: Response,
	_next: NextFunction,
) => {
	if (config.node_env === "development") {
		console.error("GlobalErrorHandler:", err);
	}

	let statusCode: number = httpStatus.INTERNAL_SERVER_ERROR;
	let message = "Internal Server Error";
	let errorName = "InternalServerError";
	let errorSources: TErrorSource[] = [];

	if (err instanceof AppError) {
		statusCode = err.statusCode;
		message = err.message;
		errorName = err.name;
	} else if (err instanceof ZodError) {
		statusCode = httpStatus.BAD_REQUEST;
		errorName = "ZodValidationError";
		errorSources = err.issues.map((issue) => ({
			path: issue.path.join(".") || "body",
			message: issue.message,
		}));
		message = errorSources[0]?.message || "Validation failed";
	} else if (err instanceof Prisma.PrismaClientValidationError) {
		statusCode = httpStatus.BAD_REQUEST;
		errorName = "PrismaValidationError";
		message = "Invalid field type or missing required fields";
	} else if (err instanceof Prisma.PrismaClientKnownRequestError) {
		errorName = "PrismaKnownRequestError";
		if (err.code === "P2002") {
			statusCode = httpStatus.CONFLICT;
			message = "A record with this unique value already exists";
		} else if (err.code === "P2003") {
			statusCode = httpStatus.BAD_REQUEST;
			message = "Foreign key constraint failed";
		} else if (err.code === "P2025") {
			statusCode = httpStatus.NOT_FOUND;
			message = "Requested record was not found";
		} else {
			statusCode = httpStatus.BAD_REQUEST;
			message = "Database request error";
		}
	} else if (err instanceof Prisma.PrismaClientInitializationError) {
		errorName = "PrismaInitializationError";
		if (err.errorCode === "P1000") {
			statusCode = httpStatus.UNAUTHORIZED;
			message = "Database authentication failed";
		} else if (err.errorCode === "P1001") {
			statusCode = httpStatus.SERVICE_UNAVAILABLE;
			message = "Cannot reach database server";
		}
	} else if (err instanceof Prisma.PrismaClientUnknownRequestError) {
		statusCode = httpStatus.INTERNAL_SERVER_ERROR;
		errorName = "PrismaUnknownRequestError";
		message = "Error occurred during database query execution";
	} else if (err instanceof Error) {
		errorName = err.name || "Error";
		if (err.name === "TokenExpiredError") {
			statusCode = httpStatus.UNAUTHORIZED;
			message = "Session expired. Please log in again.";
		} else if (err.name === "JsonWebTokenError") {
			statusCode = httpStatus.UNAUTHORIZED;
			message = "Invalid authentication token.";
		} else {
			message = err.message || message;
		}
	}

	const isDev = config.node_env === "development";

	res.status(statusCode).json({
		success: false,
		statusCode,
		name: isDev ? errorName : statusCode >= 500 ? "InternalServerError" : errorName,
		message:
			!isDev && statusCode >= 500 ? "Internal Server Error" : message,
		...(errorSources.length > 0 ? { errorSources } : {}),
		...(isDev && err instanceof Error ? { stack: err.stack } : {}),
	});
};
