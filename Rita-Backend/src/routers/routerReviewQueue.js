import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import requirePlatformRole from "../middleware/requirePlatformRole.js";
import validate from "../middleware/validate.js";
import { PLATFORM_ROLES } from "../utils/userRoles.js";
import { resolveReviewSchema } from "../validators/phase8Validator.js";
import controller from "../controllers/controllerReviewQueue.js";

const router = express.Router();
router.use(
  verifyToken,
  requirePlatformRole(PLATFORM_ROLES.REVIEWER, PLATFORM_ROLES.PLATFORM_ADMIN),
);

router.get("/", controller.listQueue);
router.get("/:id/file", controller.getReviewFile);
router.post(
  "/:id/resolve",
  validate({ body: resolveReviewSchema }),
  controller.resolveReview,
);

export default router;
