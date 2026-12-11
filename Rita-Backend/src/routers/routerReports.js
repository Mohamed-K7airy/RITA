import express from "express";
import requirePermission from "../middleware/requirePermission.js";
import validate from "../middleware/validate.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import {
  createShareLinkSchema,
  exportReportSchema,
} from "../validators/phase8Validator.js";
import controller from "../controllers/controllerReports.js";

const router = express.Router({ mergeParams: true });

router
  .route("/")
  .get(requirePermission(P.REPORT_READ), controller.listReports)
  .post(
    requirePermission(P.REPORT_EXPORT),
    validate({ body: exportReportSchema }),
    controller.exportReport,
  );

router.get(
  "/:id/download",
  requirePermission(P.REPORT_DOWNLOAD),
  controller.downloadReport,
);

// Q2: report.share is owner/admin ONLY
router.post(
  "/:id/share",
  requirePermission(P.REPORT_SHARE),
  validate({ body: createShareLinkSchema }),
  controller.shareReport,
);

router.delete(
  "/:id",
  requirePermission(P.REPORT_DELETE),
  controller.deleteReport,
);

export default router;
