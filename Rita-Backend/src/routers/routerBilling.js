import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import resolveTenant from "../middleware/resolveTenant.js";
import requirePermission from "../middleware/requirePermission.js";
import validate from "../middleware/validate.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import { createCheckoutSchema } from "../validators/phase9Validator.js";
import controller from "../controllers/controllerBilling.js";

const router = express.Router();
router.use(verifyToken, resolveTenant);

router.get("/", requirePermission(P.BILLING_READ), controller.getSummary);

router.post(
  "/checkout",
  requirePermission(P.BILLING_MANAGE),
  validate({ body: createCheckoutSchema }),
  controller.checkout,
);

router.post(
  "/subscriptions/:id/cancel",
  requirePermission(P.BILLING_MANAGE),
  controller.cancelSubscription,
);

router.post(
  "/payments/:id/refund",
  requirePermission(P.BILLING_MANAGE),
  controller.refundPayment,
);

export default router;
