import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import resolveTenant from "../middleware/resolveTenant.js";
import requirePermission from "../middleware/requirePermission.js";
import validate from "../middleware/validate.js";
import { authLimiter } from "../middleware/rateLimiters.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import {
  acceptInvitationSchema,
  createInvitationSchema,
  invitationIdParamsSchema,
} from "../validators/invitationValidator.js";
import controller from "../controllers/controllerInvitations.js";

const router = express.Router();
router.use(verifyToken);

// Static pre-tenant route: organizationId is derived strictly from the invitation token
router.post(
  "/accept",
  authLimiter,
  validate({ body: acceptInvitationSchema }),
  controller.acceptInvitation,
);

router
  .route("/")
  .get(
    resolveTenant,
    requirePermission(P.MEMBERS_READ),
    controller.listInvitations,
  )
  .post(
    resolveTenant,
    requirePermission(P.MEMBERS_INVITE),
    validate({ body: createInvitationSchema }),
    controller.createInvitation,
  );

router.delete(
  "/:id",
  resolveTenant,
  requirePermission(P.MEMBERS_INVITE),
  validate({ params: invitationIdParamsSchema }),
  controller.revokeInvitation,
);

export default router;
