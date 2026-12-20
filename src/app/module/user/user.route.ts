import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { profileImageUpload } from "../../lib/multer";
import { auth } from "../../middleware/checkAuth";
import { UserController } from "./user.controller";

const router = Router();

router.patch(
	"/profile-image",
	auth(Role.STUDENT, Role.TEACHER, Role.ALUMNI, Role.MODERATOR, Role.ADMIN),
	profileImageUpload,
	UserController.uploadProfileImage,
);

export const UserRoutes = router;
