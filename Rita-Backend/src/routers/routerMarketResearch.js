import express from "express";
import requirePermission from "../middleware/requirePermission.js";
import validate from "../middleware/validate.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import { recordMarketSignalSchema } from "../validators/phase9Validator.js";
import controller from "../controllers/controllerMarketResearch.js";

const router = express.Router({ mergeParams: true });

router
  .route("/")
  .get(requirePermission(P.RESEARCH_READ), controller.listSignals)
  .post(
    requirePermission(P.RESEARCH_REFRESH),
    validate({ body: recordMarketSignalSchema }),
    controller.createSignal,
  );

export default router;
