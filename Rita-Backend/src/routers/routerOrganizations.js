import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import resolveTenant from "../middleware/resolveTenant.js";
import requirePermission from "../middleware/requirePermission.js";
import validate from "../middleware/validate.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import {
  transferOwnershipSchema,
  updateOrganizationSchema,
} from "../validators/organizationValidator.js";
import controller from "../controllers/controllerOrganizations.js";

const router = express.Router();
router.use(verifyToken, resolveTenant);

router
  .route("/current")
  .get(requirePermission(P.ORG_READ), controller.getCurrent)
  .patch(
    requirePermission(P.ORG_UPDATE),
    validate({ body: updateOrganizationSchema }),
    controller.updateCurrent,
  );

router.post(
  "/current/transfer-ownership",
  requirePermission(P.OWNERSHIP_TRANSFER),
  validate({ body: transferOwnershipSchema }),
  controller.transferOwnership,
);

export default router;
