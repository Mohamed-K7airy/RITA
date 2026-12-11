import express from "express";
import requirePermission from "../middleware/requirePermission.js";
import validate from "../middleware/validate.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import {
  createProductSchema,
  productIdParamsSchema,
  updateProductSchema,
} from "../validators/productValidator.js";
import controller from "../controllers/controllerProducts.js";

const router = express.Router({ mergeParams: true });

router
  .route("/")
  .get(requirePermission(P.PROFILE_READ), controller.listProducts)
  .post(
    requirePermission(P.PROFILE_WRITE),
    validate({ body: createProductSchema }),
    controller.createProduct,
  );

router
  .route("/:id")
  .get(
    requirePermission(P.PROFILE_READ),
    validate({ params: productIdParamsSchema }),
    controller.getProduct,
  )
  .patch(
    requirePermission(P.PROFILE_WRITE),
    validate({ params: productIdParamsSchema, body: updateProductSchema }),
    controller.updateProduct,
  )
  .delete(
    requirePermission(P.PROFILE_DELETE),
    validate({ params: productIdParamsSchema }),
    controller.deleteProduct,
  );

export default router;
