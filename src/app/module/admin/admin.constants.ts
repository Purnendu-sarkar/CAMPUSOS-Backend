import { UserStatus } from "../../../generated/prisma/enums";
import httpStatus from "http-status";
import { AppError } from "../../errors/AppError";

export const STATUS_TRANSITIONS: Readonly<Record<UserStatus, readonly UserStatus[]>> = {
	PENDING_VERIFICATION: [UserStatus.ACTIVE, UserStatus.PENDING_APPROVAL],
	PENDING_APPROVAL: [UserStatus.ACTIVE, UserStatus.REJECTED],
	ACTIVE: [UserStatus.SUSPENDED, UserStatus.DEACTIVATED],
	SUSPENDED: [UserStatus.ACTIVE],
	DEACTIVATED: [UserStatus.ACTIVE],
	REJECTED: [],
};

export const isAllowedStatusTransition = (from: UserStatus, to: UserStatus) => STATUS_TRANSITIONS[from].includes(to);

export const STATUS_ACTIONS = {
	approve: UserStatus.ACTIVE,
	reject: UserStatus.REJECTED,
	suspend: UserStatus.SUSPENDED,
	activate: UserStatus.ACTIVE,
	deactivate: UserStatus.DEACTIVATED,
} as const;

const DISABLING_STATUSES: readonly UserStatus[] = [UserStatus.SUSPENDED, UserStatus.DEACTIVATED, UserStatus.REJECTED];

export const assertSelfDisabling = (actorId: string, targetId: string, status: UserStatus) => {
	if (actorId === targetId && DISABLING_STATUSES.includes(status)) throw new AppError(httpStatus.FORBIDDEN, "An administrator cannot disable their own account.");
};

export const assertLastAdminProtection = (isAdmin: boolean, adminCount: number) => {
	if (isAdmin && adminCount <= 1) throw new AppError(httpStatus.CONFLICT, "The last administrator cannot be removed or disabled.");
};
