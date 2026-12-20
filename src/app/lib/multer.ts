import multer from "multer";
import type { NextFunction, Request, Response } from "express";
import { AppError } from "../errors/AppError";

const MAX_PROFILE_IMAGE_BYTES = 2 * 1024 * 1024;
const allowedMimeTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const storage = multer.memoryStorage();
const profileUpload = multer({
	storage,
	limits: { fileSize: MAX_PROFILE_IMAGE_BYTES, files: 1 },
	fileFilter: (_req, file, callback) => callback(null, allowedMimeTypes.has(file.mimetype)),
});

export const profileImageUpload = (req: Request, res: Response, next: NextFunction) => profileUpload.single("profileImage")(req, res, (error: unknown) => {
	if (error) return next(new AppError(400, error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE" ? "Profile image must be 2 MB or smaller." : "Only JPEG, PNG, and WebP images are allowed."));
	next();
});

export const imageValidation = {
	maxBytes: MAX_PROFILE_IMAGE_BYTES,
	allowedMimeTypes,
};
