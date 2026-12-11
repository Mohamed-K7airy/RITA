import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import resolveTenant from "../middleware/resolveTenant.js";
import requirePermission from "../middleware/requirePermission.js";
import validate from "../middleware/validate.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import {
  confirmDataDeletionSchema,
  createDataRequestSchema,
} from "../validators/phase9Validator.js";
import controller from "../controllers/controllerDataRequests.js";

const router = express.Router();
router.use(verifyToken, resolveTenant);

router
  .route("/")
  .get(requirePermission(P.DATA_REQUEST_READ), controller.listRequests)
  .post(
    requirePermission(P.DATA_REQUEST_CREATE),
    validate({ body: createDataRequestSchema }),
    controller.createRequest,
  );

router.get(
  "/:id/download",
  requirePermission(P.DATA_REQUEST_READ),
  controller.downloadExport,
);

// Q10: Explicit owner confirmation required for deletion
router.post(
  "/:id/confirm",
  requirePermission(P.DATA_REQUEST_CONFIRM),
  validate({ body: confirmDataDeletionSchema }),
  controller.confirmDeletion,
);

router.post(
  "/:id/cancel",
  requirePermission(P.DATA_REQUEST_CREATE),
  controller.cancelRequest,
);

export default router;
