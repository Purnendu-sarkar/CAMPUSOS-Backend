import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth, authAllowPending } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import { AuthController } from "./auth.controller";
import { AuthValidation } from "./auth.validation";
import { z } from "zod";

const router = Router();
const inviteSchema = z.object({ email: z.email(), role: z.enum([Role.TEACHER, Role.MODERATOR, Role.ADMIN]), profile: z.record(z.string(), z.unknown()).optional() }).strict();
const acceptInviteSchema = z.object({ token: z.string().min(32), name: z.string().trim().min(2).max(100), password: z.string().min(10), profile: z.record(z.string(), z.unknown()).optional() }).strict();

router.post("/register/student", validateRequest(AuthValidation.StudentRegistrationZodSchema), AuthController.registerStudent);
router.post("/register/alumni", validateRequest(AuthValidation.AlumniRegistrationZodSchema), AuthController.registerAlumni);
router.post("/verify-email", validateRequest(AuthValidation.VerifyEmailZodSchema), AuthController.verifyEmail);
router.post("/resend-otp", validateRequest(AuthValidation.ResendOtpZodSchema), AuthController.resendOtp);
router.post("/login", validateRequest(AuthValidation.LoginZodSchema), AuthController.loginUser);
router.post("/google", validateRequest(AuthValidation.GoogleLoginZodSchema), AuthController.googleLogin);
router.post("/refresh-token", AuthController.refreshToken);
router.post("/logout", AuthController.logout);
router.post("/logout-all", authAllowPending(), AuthController.logoutAll);
router.get("/me", authAllowPending(), AuthController.getMe);
router.post("/change-password", auth(), validateRequest(AuthValidation.ChangePasswordZodSchema), AuthController.changePassword);
router.post("/forgot-password", validateRequest(AuthValidation.ForgotPasswordZodSchema), AuthController.forgotPassword);
router.post("/reset-password", validateRequest(AuthValidation.ResetPasswordZodSchema), AuthController.resetPassword);
router.get("/invite/:token", AuthController.previewInvite);
router.post("/accept-invite", validateRequest(acceptInviteSchema), AuthController.acceptInvite);
router.post("/admin/invites", auth(Role.ADMIN), validateRequest(inviteSchema), AuthController.createInvite);
router.patch("/admin/alumni/:userId/review", auth(Role.ADMIN), validateRequest(AuthValidation.ReviewAlumniZodSchema), AuthController.reviewAlumni);
router.get("/admin/users", auth(Role.ADMIN), AuthController.getAdminUsers);

export const AuthRoutes = router;
