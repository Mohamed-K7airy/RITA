import express from "express";
import requirePermission from "../middleware/requirePermission.js";
import validate from "../middleware/validate.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import { createCheckInSchema } from "../validators/phase8Validator.js";
import controller from "../controllers/controllerCheckIns.js";

const router = express.Router({ mergeParams: true });

router
  .route("/")
  .get(requirePermission(P.CHECKIN_READ), controller.listCheckIns)
  .post(
    requirePermission(P.CHECKIN_CREATE),
    validate({ body: createCheckInSchema }),
    controller.createCheckIn,
  );

export default router;
