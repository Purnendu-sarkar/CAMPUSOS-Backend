import { Router } from "express";
import { requirePermission } from "../../middleware/checkAuth";
import { validateRequestParts } from "../../middleware/validateRequestParts";
import { createAuthRateLimiter } from "../../middleware/authRateLimiter";
import { PERMISSIONS } from "../auth/auth.constants";
import { AdminController } from "./admin.controller";
import { AdminValidation } from "./admin.validation";

const router = Router();
const admin = requirePermission(PERMISSIONS.manageUsers);
const audit = requirePermission(PERMISSIONS.viewAuditLogs);

router.get("/users", admin, validateRequestParts({ query: AdminValidation.listUsersQuery }), AdminController.listUsers);
router.get("/users/:id", admin, validateRequestParts({ params: AdminValidation.userParams }), AdminController.getUserDetail);
router.post("/users/:id/approve", admin, validateRequestParts({ params: AdminValidation.userParams, body: AdminValidation.statusBody }), AdminController.approve);
router.post("/users/:id/reject", admin, validateRequestParts({ params: AdminValidation.userParams, body: AdminValidation.statusBody }), AdminController.reject);
router.post("/users/:id/suspend", admin, validateRequestParts({ params: AdminValidation.userParams, body: AdminValidation.statusBody }), AdminController.suspend);
router.post("/users/:id/activate", admin, validateRequestParts({ params: AdminValidation.userParams, body: AdminValidation.statusBody }), AdminController.activate);
router.post("/users/:id/deactivate", admin, validateRequestParts({ params: AdminValidation.userParams, body: AdminValidation.statusBody }), AdminController.deactivate);
router.post("/users/:id/roles", admin, validateRequestParts({ params: AdminValidation.userParams, body: AdminValidation.grantRoleBody }), AdminController.grantRole);
router.delete("/users/:id/roles/:role", admin, validateRequestParts({ params: AdminValidation.roleParams }), AdminController.revokeRole);
router.post("/users/:id/convert-to-alumni", admin, validateRequestParts({ params: AdminValidation.userParams, body: AdminValidation.convertAlumniBody }), AdminController.convertToAlumni);
router.post("/invites", admin, validateRequestParts({ body: AdminValidation.inviteBody }), AdminController.createInvite);
router.get("/invites", admin, validateRequestParts({ query: AdminValidation.inviteListQuery }), AdminController.listInvites);
router.post("/invites/:id/resend", createAuthRateLimiter("inviteResend", true), admin, validateRequestParts({ params: AdminValidation.inviteParams }), AdminController.resendInvite);
router.get("/audit-logs", audit, validateRequestParts({ query: AdminValidation.auditQuery }), AdminController.listAuditLogs);

export const AdminRoutes = router;
