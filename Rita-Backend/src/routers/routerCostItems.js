import express from "express";
import requirePermission from "../middleware/requirePermission.js";
import validate from "../middleware/validate.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import {
  costItemIdParamsSchema,
  createCostItemSchema,
  updateCostItemSchema,
} from "../validators/costItemValidator.js";
import controller from "../controllers/controllerCostItems.js";

const router = express.Router({ mergeParams: true });

router
  .route("/")
  .get(requirePermission(P.PROFILE_READ), controller.listCostItems)
  .post(
    requirePermission(P.PROFILE_WRITE),
    validate({ body: createCostItemSchema }),
    controller.createCostItem,
  );

router
  .route("/:id")
  .get(
    requirePermission(P.PROFILE_READ),
    validate({ params: costItemIdParamsSchema }),
    controller.getCostItem,
  )
  .patch(
    requirePermission(P.PROFILE_WRITE),
    validate({ params: costItemIdParamsSchema, body: updateCostItemSchema }),
    controller.updateCostItem,
  )
  .delete(
    requirePermission(P.PROFILE_DELETE),
    validate({ params: costItemIdParamsSchema }),
    controller.deleteCostItem,
  );

export default router;
