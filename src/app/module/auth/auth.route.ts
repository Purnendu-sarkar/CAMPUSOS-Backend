import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth, authAllowPending } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import { AuthController } from "./auth.controller";
import { AuthValidation } from "./auth.validation";

const router = Router();

const ALL_CAMPUSOS_ROLES = [
	Role.STUDENT,
	Role.TEACHER,
	Role.ALUMNI,
	Role.CLUB_ADMIN,
	Role.MODERATOR,
	Role.UNIVERSITY_ADMIN,
];

// Self-registration & email verification
router.post(
	"/register/student",
	validateRequest(AuthValidation.StudentRegistrationZodSchema),
	AuthController.registerStudent,
);

router.post(
	"/register/alumni",
	validateRequest(AuthValidation.AlumniRegistrationZodSchema),
	AuthController.registerAlumni,
);

router.post(
	"/verify-email",
	validateRequest(AuthValidation.VerifyEmailZodSchema),
	AuthController.verifyEmail,
);

router.post(
	"/resend-otp",
	validateRequest(AuthValidation.ResendOtpZodSchema),
	AuthController.resendOtp,
);

// Authentication & session management
router.post(
	"/login",
	validateRequest(AuthValidation.LoginZodSchema),
	AuthController.loginUser,
);

router.post(
	"/google",
	validateRequest(AuthValidation.GoogleLoginZodSchema),
	AuthController.googleLogin,
);

router.post("/refresh-token", AuthController.refreshToken);

router.post(
	"/logout",
	authAllowPending(...ALL_CAMPUSOS_ROLES),
	AuthController.logout,
);

router.get(
	"/me",
	authAllowPending(...ALL_CAMPUSOS_ROLES),
	AuthController.getMe,
);

// Password management
router.post(
	"/change-password",
	auth(...ALL_CAMPUSOS_ROLES),
	validateRequest(AuthValidation.ChangePasswordZodSchema),
	AuthController.changePassword,
);

router.post(
	"/forgot-password",
	validateRequest(AuthValidation.ForgotPasswordZodSchema),
	AuthController.forgotPassword,
);

router.post(
	"/reset-password",
	validateRequest(AuthValidation.ResetPasswordZodSchema),
	AuthController.resetPassword,
);

// Administration & onboarding management
router.post(
	"/admin/create-user",
	auth(Role.UNIVERSITY_ADMIN),
	validateRequest(AuthValidation.AdminCreateUserZodSchema),
	AuthController.adminCreateUser,
);

router.patch(
	"/admin/alumni/:userId/review",
	auth(Role.UNIVERSITY_ADMIN, Role.MODERATOR),
	validateRequest(AuthValidation.ReviewAlumniZodSchema),
	AuthController.reviewAlumni,
);

router.get(
	"/admin/users",
	auth(Role.UNIVERSITY_ADMIN, Role.MODERATOR),
	AuthController.getAdminUsers,
);

export const AuthRoutes = router;
