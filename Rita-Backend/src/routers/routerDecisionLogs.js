import express from "express";
import requirePermission from "../middleware/requirePermission.js";
import validate from "../middleware/validate.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import { createDecisionSchema } from "../validators/phase8Validator.js";
import controller from "../controllers/controllerDecisionLogs.js";

const router = express.Router({ mergeParams: true });

router
  .route("/")
  .get(requirePermission(P.DECISION_READ), controller.listDecisions)
  .post(
    requirePermission(P.DECISION_CREATE),
    validate({ body: createDecisionSchema }),
    controller.createDecision,
  );

router.delete(
  "/:id",
  requirePermission(P.DECISION_DELETE),
  controller.deleteDecision,
);

export default router;
