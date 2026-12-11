import express from "express";
import requirePermission from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerJobs.js";

const router = express.Router({ mergeParams: true });

router.get(
  "/",
  requirePermission(P.UPLOAD_READ, P.REPORT_READ),
  controller.listJobs,
);

router.get(
  "/:id",
  requirePermission(P.UPLOAD_READ, P.REPORT_READ),
  controller.getJob,
);

export default router;
