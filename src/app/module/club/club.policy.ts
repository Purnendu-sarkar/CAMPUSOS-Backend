import httpStatus from "http-status";
import { AppError } from "../../errors/AppError";

export const slugify = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
export const assertPresidentAssignmentAllowed = (isGlobalAdmin: boolean) => {
	if (!isGlobalAdmin) throw new AppError(httpStatus.FORBIDDEN, "Only a global Admin may assign a President.");
};
export const assertOnlyPresidentProtection = (isPresident: boolean, presidentCount: number, nextRole?: string) => {
	if (isPresident && presidentCount === 1 && nextRole && nextRole !== "PRESIDENT") throw new AppError(httpStatus.CONFLICT, "The only President cannot be demoted.");
	if (isPresident && presidentCount === 1 && !nextRole) throw new AppError(httpStatus.CONFLICT, "The only President cannot be removed.");
};
