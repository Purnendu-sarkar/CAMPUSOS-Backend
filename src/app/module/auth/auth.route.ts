import { Router } from "express";
import { auth, authAllowPending } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import { createAuthRateLimiter } from "../../middleware/authRateLimiter";
import { AuthController } from "./auth.controller";
import { AuthValidation } from "./auth.validation";

const router = Router();
const acceptInviteSchema = AuthValidation.AcceptInviteZodSchema;

router.post("/register/student", createAuthRateLimiter("register"), validateRequest(AuthValidation.StudentRegistrationZodSchema), AuthController.registerStudent);
router.post("/register/alumni", createAuthRateLimiter("register"), validateRequest(AuthValidation.AlumniRegistrationZodSchema), AuthController.registerAlumni);
router.post("/verify-email", createAuthRateLimiter("otpVerify", true), validateRequest(AuthValidation.VerifyEmailZodSchema), AuthController.verifyEmail);
router.post("/resend-otp", createAuthRateLimiter("otpResend", true), validateRequest(AuthValidation.ResendOtpZodSchema), AuthController.resendOtp);
router.post("/login", createAuthRateLimiter("login", true), validateRequest(AuthValidation.LoginZodSchema), AuthController.loginUser);
router.post("/google", validateRequest(AuthValidation.GoogleLoginZodSchema), AuthController.googleLogin);
router.post("/refresh-token", AuthController.refreshToken);
router.post("/logout", AuthController.logout);
router.post("/logout-all", authAllowPending(), AuthController.logoutAll);
router.get("/me", authAllowPending(), AuthController.getMe);
router.post("/change-password", auth(), validateRequest(AuthValidation.ChangePasswordZodSchema), AuthController.changePassword);
router.post("/forgot-password", createAuthRateLimiter("forgotPassword", true), validateRequest(AuthValidation.ForgotPasswordZodSchema), AuthController.forgotPassword);
router.post("/reset-password", validateRequest(AuthValidation.ResetPasswordZodSchema), AuthController.resetPassword);
router.post("/invite/preview", validateRequest(AuthValidation.InvitePreviewZodSchema), AuthController.previewInvite);
router.post("/accept-invite", validateRequest(acceptInviteSchema), AuthController.acceptInvite);

export const AuthRoutes = router;
