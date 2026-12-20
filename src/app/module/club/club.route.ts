import { Router } from "express";
import { auth, requireClubRole, requirePermission } from "../../middleware/checkAuth";
import { PERMISSIONS } from "../auth/auth.constants";
import { ClubController } from "./club.controller";

const router = Router();
router.post("/", auth(), ClubController.create);
router.get("/my", auth(), ClubController.my);
router.post("/:clubId/members", requireClubRole("PRESIDENT", "ADMIN"), ClubController.addMember);
router.patch("/:clubId/advisor", requireClubRole("PRESIDENT"), ClubController.setAdvisor);
router.post("/admin/:clubId/approve", requirePermission(PERMISSIONS.manageClubs), ClubController.approve);
export const ClubRoutes = router;
