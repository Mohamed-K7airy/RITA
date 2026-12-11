import Notification from "../models/modelNotification.js";
import { getPagination, pageMeta } from "../utils/queryHelpers.js";
import { emitToOrg } from "../sockets/index.js";
import { fail } from "../utils/fail.js";

export const createNotification = async ({
  userId,
  organizationId = null,
  scope = "org",
  type,
  titleKey,
  bodyKey,
  params = {},
  link = null,
}) => {
  const doc = await Notification.create({
    userId,
    organizationId: scope === "global" ? null : organizationId,
    scope,
    type,
    titleKey,
    bodyKey,
    params,
    link,
  });

  if (scope === "org" && organizationId) {
    emitToOrg(organizationId, "notification:new", {
      notificationId: String(doc._id),
      userId: String(userId),
      type,
      titleKey,
    });
  }

  return doc.toJSON();
};

export const listMyNotifications = async ({
  userId,
  organizationId,
  query = {},
}) => {
  const { page, limit, skip } = getPagination(query, 20, 100);

  // R-15: strictly return notifications belonging to the active organization OR global scope
  const filter = {
    userId,
    $or: [
      { scope: "org", organizationId },
      { scope: "global", organizationId: null },
    ],
  };

  if (query.unreadOnly === "true") {
    filter.readAt = null;
  }

  const [notifications, total] = await Promise.all([
    Notification.unscoped("user_org_and_global_notifications")
      .find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Notification.unscoped("user_org_and_global_notifications").countDocuments(
      filter,
    ),
  ]);

  return {
    notifications: notifications.map((n) => n.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const markNotificationRead = async ({
  userId,
  organizationId,
  notificationId,
}) => {
  const updated = await Notification.unscoped("user_mark_notification_read")
    .findOneAndUpdate(
      {
        _id: notificationId,
        userId,
        $or: [
          { scope: "org", organizationId },
          { scope: "global", organizationId: null },
        ],
      },
      { $set: { readAt: new Date() } },
      { new: true },
    );

  if (!updated) {
    throw fail("Notification not found", 404);
  }
  return updated.toJSON();
};
