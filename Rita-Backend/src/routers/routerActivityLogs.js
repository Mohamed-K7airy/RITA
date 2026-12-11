import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import resolveTenant from "../middleware/resolveTenant.js";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerActivityLogs.js";

const router = express.Router();
router.use(verifyToken, resolveTenant, requirePermission(P.AUDIT_READ));

router.get("/", controller.getLogs);
router.get("/actions", controller.getActionTypes);
router.get("/:id", controller.getLog);

export default router;
