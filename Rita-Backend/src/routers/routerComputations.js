import express from "express";
import requirePermission from "../middleware/requirePermission.js";
import validate from "../middleware/validate.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import {
  computationIdParamsSchema,
  runEngineSchema,
  runOptimizeSchema,
} from "../validators/computationValidator.js";
import controller from "../controllers/controllerComputations.js";

const router = express.Router({ mergeParams: true });

router.get("/", requirePermission(P.COMPUTE_READ), controller.listComputations);

router.post(
  "/engine",
  requirePermission(P.COMPUTE_RUN),
  validate({ body: runEngineSchema }),
  controller.runEngine,
);

router.post(
  "/optimize",
  requirePermission(P.OPTIMIZE_RUN),
  validate({ body: runOptimizeSchema }),
  controller.runOptimize,
);

router.get(
  "/:id",
  requirePermission(P.COMPUTE_READ),
  validate({ params: computationIdParamsSchema }),
  controller.getComputation,
);

export default router;
