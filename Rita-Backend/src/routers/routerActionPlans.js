import express from "express";
import requirePermission from "../middleware/requirePermission.js";
import validate from "../middleware/validate.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import {
  createActionPlanSchema,
  updatePlanStepSchema,
} from "../validators/phase8Validator.js";
import controller from "../controllers/controllerActionPlans.js";

const router = express.Router({ mergeParams: true });

router
  .route("/")
  .get(requirePermission(P.PLAN_READ), controller.listPlans)
  .post(
    requirePermission(P.PLAN_UPDATE),
    validate({ body: createActionPlanSchema }),
    controller.createPlan,
  );

router.get("/:id", requirePermission(P.PLAN_READ), controller.getPlan);

router.post(
  "/:id/activate",
  requirePermission(P.PLAN_UPDATE),
  controller.activatePlan,
);

router.patch(
  "/:id/steps/:stepId",
  requirePermission(P.PLAN_UPDATE),
  validate({ body: updatePlanStepSchema }),
  controller.updateStep,
);

export default router;
