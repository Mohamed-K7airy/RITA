import express from "express";
import requirePermission from "../middleware/requirePermission.js";
import {
  salesUpload,
  verifySalesFileMagicBytes,
} from "../middleware/upload.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import controller from "../controllers/controllerUploads.js";

const router = express.Router({ mergeParams: true });

router.get("/", requirePermission(P.UPLOAD_READ), controller.listUploads);

router.post(
  "/sales",
  requirePermission(P.UPLOAD_CREATE),
  requirePermission(P.UPLOAD_ANALYZE),
  salesUpload.single("file"),
  verifySalesFileMagicBytes,
  controller.uploadSales,
);

router.get(
  "/:id/download",
  requirePermission(P.UPLOAD_READ),
  controller.getDownloadUrl,
);

router
  .route("/:id")
  .get(requirePermission(P.UPLOAD_READ), controller.getUpload)
  .delete(requirePermission(P.UPLOAD_DELETE), controller.deleteUpload);

export default router;
