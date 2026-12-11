import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import resolveTenant from "../middleware/resolveTenant.js";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerNotifications.js";

const router = express.Router();
router.use(verifyToken, resolveTenant);

router.get(
  "/",
  requirePermission(P.NOTIFICATIONS_READ),
  controller.listMine,
);

router.patch(
  "/:id/read",
  requirePermission(P.NOTIFICATIONS_UPDATE),
  controller.markRead,
);

export default router;
