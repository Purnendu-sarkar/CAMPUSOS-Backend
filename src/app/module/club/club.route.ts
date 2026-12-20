import { Router } from "express";
import { requireAuth, requirePermission } from "../../middleware/checkAuth";
import { validateRequestParts } from "../../middleware/validateRequestParts";
import { PERMISSIONS } from "../auth/auth.constants";
import { ClubController } from "./club.controller";
import { ClubValidation } from "./club.validation";

const router = Router();
router.post("/", requireAuth, validateRequestParts({ body: ClubValidation.create }), ClubController.create);
router.get("/my", requireAuth, ClubController.my);
router.get("/:clubId", requireAuth, validateRequestParts({ params: ClubValidation.clubParams }), ClubController.detail);
router.post("/:clubId/members", requireAuth, validateRequestParts({ params: ClubValidation.clubParams, body: ClubValidation.addMember }), ClubController.addMember);
router.patch("/:clubId/members/:userId", requireAuth, validateRequestParts({ params: ClubValidation.memberParams, body: ClubValidation.memberRole }), ClubController.changeRole);
router.delete("/:clubId/members/:userId", requireAuth, validateRequestParts({ params: ClubValidation.memberParams }), ClubController.remove);
router.patch("/:clubId/advisor", requireAuth, validateRequestParts({ params: ClubValidation.clubParams, body: ClubValidation.advisor }), ClubController.setAdvisor);

const admin = requirePermission(PERMISSIONS.manageClubs);
const adminRouter = Router();
adminRouter.post("/:clubId/approve", admin, validateRequestParts({ params: ClubValidation.clubParams, body: ClubValidation.adminAction }), ClubController.approve);
adminRouter.post("/:clubId/reject", admin, validateRequestParts({ params: ClubValidation.clubParams, body: ClubValidation.adminStatus }), ClubController.reject);
adminRouter.post("/:clubId/suspend", admin, validateRequestParts({ params: ClubValidation.clubParams, body: ClubValidation.adminStatus }), ClubController.suspend);

export const ClubRoutes = router;
export const ClubAdminRoutes = adminRouter;
