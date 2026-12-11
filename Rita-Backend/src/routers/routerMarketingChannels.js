import express from "express";
import requirePermission from "../middleware/requirePermission.js";
import validate from "../middleware/validate.js";
import { PERMISSIONS as P } from "../utils/userRoles.js";
import {
  channelIdParamsSchema,
  createChannelSchema,
  updateChannelSchema,
} from "../validators/marketingChannelValidator.js";
import controller from "../controllers/controllerMarketingChannels.js";

const router = express.Router({ mergeParams: true });

router
  .route("/")
  .get(requirePermission(P.PROFILE_READ), controller.listChannels)
  .post(
    requirePermission(P.PROFILE_WRITE),
    validate({ body: createChannelSchema }),
    controller.createChannel,
  );

router
  .route("/:id")
  .get(
    requirePermission(P.PROFILE_READ),
    validate({ params: channelIdParamsSchema }),
    controller.getChannel,
  )
  .patch(
    requirePermission(P.PROFILE_WRITE),
    validate({ params: channelIdParamsSchema, body: updateChannelSchema }),
    controller.updateChannel,
  )
  .delete(
    requirePermission(P.PROFILE_DELETE),
    validate({ params: channelIdParamsSchema }),
    controller.deleteChannel,
  );

export default router;
