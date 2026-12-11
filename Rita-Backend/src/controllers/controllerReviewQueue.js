import asyncWrapper from "../middleware/asyncWrapper.js";
import * as reviewQueueService from "../services/reviewQueueService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { assertId } from "../utils/queryHelpers.js";
import { send } from "../utils/respond.js";

const listQueue = asyncWrapper(async (req, res) => {
  const data = await reviewQueueService.listReviewQueue({
    actorId: req.currentUser.id,
    platformRole: req.currentUser.platformRole,
    query: req.query,
  });
  send(res, data);
});

const getReviewFile = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "review item id");
  const data = await reviewQueueService.getReviewItemReportFile({
    reviewItemId: req.params.id,
    actorId: req.currentUser.id,
    platformRole: req.currentUser.platformRole,
  });
  send(res, data);
});

const resolveReview = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "review item id");
  const item = await reviewQueueService.resolveReviewItem({
    reviewItemId: req.params.id,
    reviewerId: req.currentUser.id,
    decision: req.body.decision,
    notes: req.body.notes,
  });

  await logActivity({
    req,
    organizationId: item.organizationId,
    actorId: req.currentUser.id,
    actorType: "admin",
    action: ACTIONS.REVIEW_RESOLVE,
    resource: { kind: "ReviewQueueItem", id: item._id },
    changes: { after: { status: item.status } },
    reason: req.body.reason,
  });

  send(res, item);
});

export default {
  listQueue,
  getReviewFile,
  resolveReview,
};
