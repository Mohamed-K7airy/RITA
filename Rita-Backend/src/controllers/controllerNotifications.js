import asyncWrapper from "../middleware/asyncWrapper.js";
import * as notificationService from "../services/notificationService.js";
import { assertId } from "../utils/queryHelpers.js";
import { send } from "../utils/respond.js";

const listMine = asyncWrapper(async (req, res) => {
  const data = await notificationService.listMyNotifications({
    userId: req.currentUser.id,
    organizationId: req.tenant.organizationId,
    query: req.query,
  });
  send(res, data);
});

const markRead = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "notification id");
  const notification = await notificationService.markNotificationRead({
    userId: req.currentUser.id,
    organizationId: req.tenant.organizationId,
    notificationId: req.params.id,
  });
  send(res, notification);
});

export default {
  listMine,
  markRead,
};
