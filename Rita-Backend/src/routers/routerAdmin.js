import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import requirePlatformRole from "../middleware/requirePlatformRole.js";
import validate from "../middleware/validate.js";
import { PLATFORM_ROLES } from "../utils/userRoles.js";
import {
  adminOrgStatusSchema,
  breakGlassSchema,
  manualPaymentSchema,
} from "../validators/phase9Validator.js";
import controller from "../controllers/controllerAdmin.js";

const router = express.Router();
router.use(verifyToken, requirePlatformRole(PLATFORM_ROLES.PLATFORM_ADMIN));

router.get("/overview", controller.getOverview);

router.patch(
  "/organizations/:id/status",
  validate({ body: adminOrgStatusSchema }),
  controller.updateOrgStatus,
);

router.post(
  "/break-glass",
  validate({ body: breakGlassSchema }),
  controller.grantBreakGlass,
);

router.post(
  "/billing/manual-payment",
  validate({ body: manualPaymentSchema }),
  controller.recordManualPayment,
);

export default router;
