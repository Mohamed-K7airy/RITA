import ReviewQueueItem from "../models/modelReviewQueueItem.js";
import Report from "../models/modelReport.js";
import FileRecord from "../models/modelFile.js";
import storageService from "./integrations/storageService.js";
import { getPagination, pageMeta } from "../utils/queryHelpers.js";
import { fail } from "../utils/fail.js";

/**
 * Platform Reviewer & Admin Queue (Data Minimization — Architecture §6):
 * Exposes ONLY queue metadata + signed report download URL, never arbitrary org data.
 */
export const listReviewQueue = async ({ actorId, platformRole, query = {} }) => {
  const { page, limit, skip } = getPagination(query, 20, 100);
  const filter = {};
  if (query.status) filter.status = query.status;

  // Reviewers see unassigned pending items or items assigned to themselves
  if (platformRole === "reviewer") {
    filter.$or = [{ assignedTo: actorId }, { assignedTo: null, status: "pending" }];
  }

  const [items, total] = await Promise.all([
    ReviewQueueItem.unscoped("platform_review_queue_list")
      .find(filter)
      .sort({ priority: -1, createdAt: 1 })
      .skip(skip)
      .limit(limit),
    ReviewQueueItem.unscoped("platform_review_queue_list").countDocuments(filter),
  ]);

  return {
    items: items.map((i) => i.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const getReviewItemReportFile = async ({
  reviewItemId,
  actorId,
  platformRole,
}) => {
  const item = await ReviewQueueItem.unscoped(
    "platform_review_queue_inspect",
  ).findById(reviewItemId);
  if (!item) {
    throw fail("Review queue item not found", 404);
  }

  if (
    platformRole === "reviewer" &&
    item.assignedTo &&
    String(item.assignedTo) !== String(actorId)
  ) {
    throw fail("This review item is assigned to another reviewer", 403);
  }

  const report = await Report.forTenant(item.organizationId).findById(
    item.reportId,
  );
  if (!report || !report.fileId) {
    throw fail("Report file not found", 404);
  }

  const file = await FileRecord.forTenant(item.organizationId).findById(
    report.fileId,
  );
  if (!file || file.status === "deleted") {
    throw fail("Report file unavailable", 404);
  }

  return {
    reviewItem: item.toJSON(),
    reportFormat: report.format,
    reportLocale: report.locale,
    signedUrl: storageService.getSignedUrl(file.storage, 180),
  };
};

export const resolveReviewItem = async ({
  reviewItemId,
  reviewerId,
  decision,
  notes = "",
}) => {
  const item = await ReviewQueueItem.unscoped(
    "platform_review_queue_resolve",
  ).findById(reviewItemId);
  if (!item) {
    throw fail("Review queue item not found", 404);
  }

  const now = new Date();
  item.status = decision;
  item.assignedTo = reviewerId;
  item.notes = notes;
  item.resolvedAt = now;
  await item.save();

  await Report.forTenant(item.organizationId).updateOne(
    { _id: item.reportId },
    {
      $set: {
        "review.status": decision,
        "review.reviewedBy": reviewerId,
        "review.reviewedAt": now,
        "review.notes": notes,
      },
    },
  );

  return item.toJSON();
};
