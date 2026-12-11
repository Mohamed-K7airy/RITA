import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import resolveTenant from "../middleware/resolveTenant.js";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerPlaybooks.js";

const router = express.Router();
router.use(verifyToken, resolveTenant, requirePermission(P.PROFILE_READ));

router.get("/", controller.listPlaybooks);
router.get("/:playbookId", controller.getPlaybook);

export default router;
