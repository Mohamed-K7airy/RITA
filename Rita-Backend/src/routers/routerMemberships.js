import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import resolveTenant from "../middleware/resolveTenant.js";
import requirePermission from "../middleware/requirePermission.js";
import validate from "../middleware/validate.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import {
  changeMemberRoleSchema,
  memberIdParamsSchema,
  updateMemberStatusSchema,
} from "../validators/membershipValidator.js";
import controller from "../controllers/controllerMemberships.js";

const router = express.Router();
router.use(verifyToken, resolveTenant);

router.get("/", requirePermission(P.MEMBERS_READ), controller.listMembers);

router.patch(
  "/:id/role",
  requirePermission(P.MEMBERS_CHANGE_ROLE),
  validate({ params: memberIdParamsSchema, body: changeMemberRoleSchema }),
  controller.changeRole,
);

router.patch(
  "/:id/status",
  requirePermission(P.MEMBERS_REMOVE),
  validate({ params: memberIdParamsSchema, body: updateMemberStatusSchema }),
  controller.updateStatus,
);

router.delete(
  "/:id",
  requirePermission(P.MEMBERS_REMOVE),
  validate({ params: memberIdParamsSchema }),
  controller.removeMember,
);

export default router;
