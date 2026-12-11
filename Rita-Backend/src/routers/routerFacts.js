import express from "express";
import requirePermission from "../middleware/requirePermission.js";
import validate from "../middleware/validate.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import {
  factKeyParamsSchema,
  upsertFactsSchema,
} from "../validators/factValidator.js";
import controller from "../controllers/controllerFacts.js";

const router = express.Router({ mergeParams: true });

router
  .route("/")
  .get(requirePermission(P.PROFILE_READ), controller.listFacts)
  .post(
    requirePermission(P.PROFILE_WRITE),
    validate({ body: upsertFactsSchema }),
    controller.upsertFacts,
  );

router.get(
  "/:key/history",
  requirePermission(P.PROFILE_READ),
  validate({ params: factKeyParamsSchema }),
  controller.getFactHistory,
);

export default router;
