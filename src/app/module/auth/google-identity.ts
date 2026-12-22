import httpStatus from "http-status";
import { AppError } from "../../errors/AppError";

export const assertGoogleEmailVerified = (payload: { email_verified?: boolean } | undefined) => {
	if (payload?.email_verified !== true) throw new AppError(httpStatus.UNAUTHORIZED, "Invalid Google credential.");
};
