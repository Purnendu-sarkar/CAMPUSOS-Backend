import bcrypt from "bcryptjs";
import httpStatus from "http-status";
import { AppError } from "../../errors/AppError";

export const BCRYPT_COST = 12;
export const assertPasswordPolicy = (password: string) => {
	if (Buffer.byteLength(password, "utf8") > 72 || password.length < 10) throw new AppError(httpStatus.BAD_REQUEST, "Password must be 10 to 72 bytes long.");
};
export const hashPassword = (password: string) => bcrypt.hash(password, BCRYPT_COST);
export const comparePassword = (password: string, hash: string) => bcrypt.compare(password, hash);
export const needsRehash = (hash: string) => {
	try {
		return bcrypt.getRounds(hash) < BCRYPT_COST;
	} catch {
		return false;
	}
};
