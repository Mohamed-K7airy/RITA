import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import validate from "../middleware/validate.js";
import { updateMeSchema } from "../validators/userValidator.js";
import controller from "../controllers/controllerUsers.js";

const router = express.Router();
router.use(verifyToken);

router
  .route("/me")
  .get(controller.getProfile)
  .patch(validate({ body: updateMeSchema }), controller.updateProfile);

export default router;
