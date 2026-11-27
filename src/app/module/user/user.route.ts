import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { upload } from "../../lib/multer";
import { auth } from "../../middleware/checkAuth";
import { UserController } from "./user.controller";

const router = Router();

router.patch(
	"/profile-image",
	auth(
		Role.STUDENT,
		Role.TEACHER,
		Role.ALUMNI,
		Role.CLUB_ADMIN,
		Role.MODERATOR,
		Role.UNIVERSITY_ADMIN,
	),
	upload.single("profileImage"),
	UserController.uploadProfileImage,
);

export const UserRoutes = router;
