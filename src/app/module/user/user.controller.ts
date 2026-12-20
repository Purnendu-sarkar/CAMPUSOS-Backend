import type { Request, Response } from "express";
import httpStatus from "http-status";
import { AppError } from "../../errors/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { UserServices } from "./user.service";
import { hasSupportedImageSignature } from "../../lib/imageSignature";

const uploadProfileImage = catchAsync(async (req: Request, res: Response) => {
	if (!req.file) {
		throw new AppError(httpStatus.BAD_REQUEST, "No file provided.");
	}

	const userId = req.user?.id;
	if (!userId) {
		throw new AppError(httpStatus.UNAUTHORIZED, "User not authenticated.");
	}
	if (!hasSupportedImageSignature(req.file.buffer, req.file.mimetype)) throw new AppError(httpStatus.BAD_REQUEST, "The image content does not match its declared type.");

	const result = await UserServices.uploadProfileImage(req.file.buffer, userId);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Profile image updated successfully.",
		data: result,
	});
});

export const UserController = {
	uploadProfileImage,
};
