export const AUTH_COOKIE_NAMES = {
	access: "accessToken",
	refresh: "refreshToken",
} as const;

export const AUTH_LIFETIMES = {
	accessSeconds: 15 * 60,
	refreshSeconds: 7 * 24 * 60 * 60,
	rememberRefreshSeconds: 30 * 24 * 60 * 60,
	otpSeconds: 10 * 60,
	inviteSeconds: 72 * 60 * 60,
	otpCooldownSeconds: 60,
	maxOtpAttempts: 5,
	maxOtpResendsPerHour: 5,
} as const;

export const AUTH_RATE_LIMITS = {
	login: { windowMs: 15 * 60 * 1000, max: 10 },
	register: { windowMs: 60 * 60 * 1000, max: 10 },
	otpVerify: { windowMs: 15 * 60 * 1000, max: 10 },
	otpResend: { windowMs: 60 * 60 * 1000, max: 5 },
	forgotPassword: { windowMs: 60 * 60 * 1000, max: 5 },
	inviteResend: { windowMs: 60 * 60 * 1000, max: 5 },
} as const;

export const ROLES = ["STUDENT", "TEACHER", "ALUMNI", "MODERATOR", "ADMIN"] as const;
export type GlobalRole = (typeof ROLES)[number];

export const ACCOUNT_STATUSES = [
	"PENDING_VERIFICATION",
	"PENDING_APPROVAL",
	"ACTIVE",
	"SUSPENDED",
	"DEACTIVATED",
	"REJECTED",
] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const PERMISSIONS = {
	manageUsers: "USER_MANAGE",
	approveUsers: "USER_APPROVE",
	grantRoles: "ROLE_GRANT",
	moderateContent: "CONTENT_MODERATE",
	manageClubs: "CLUB_MANAGE",
	viewAuditLogs: "AUDIT_LOG_VIEW",
} as const;
export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ROLE_PERMISSIONS: Record<GlobalRole, readonly Permission[]> = {
	STUDENT: [],
	TEACHER: [],
	ALUMNI: [],
	MODERATOR: [PERMISSIONS.moderateContent],
	ADMIN: [
		PERMISSIONS.manageUsers,
		PERMISSIONS.approveUsers,
		PERMISSIONS.grantRoles,
		PERMISSIONS.manageClubs,
		PERMISSIONS.viewAuditLogs,
	],
};

export const getEffectivePermissions = (roles: readonly GlobalRole[]) =>
	[...new Set(roles.flatMap((role) => ROLE_PERMISSIONS[role] ?? []))];
