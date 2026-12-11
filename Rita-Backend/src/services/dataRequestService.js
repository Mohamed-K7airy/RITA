import env from "../config/env.js";
import DataRequest from "../models/modelDataRequest.js";
import Organization from "../models/modelOrganization.js";
import Business from "../models/modelBusiness.js";
import Fact from "../models/modelFact.js";
import Product from "../models/modelProduct.js";
import MarketingChannel from "../models/modelMarketingChannel.js";
import CostItem from "../models/modelCostItem.js";
import Computation from "../models/modelComputation.js";
import Conversation from "../models/modelConversation.js";
import Message from "../models/modelMessage.js";
import ActionPlan from "../models/modelActionPlan.js";
import CheckIn from "../models/modelCheckIn.js";
import DecisionLog from "../models/modelDecisionLog.js";
import Report from "../models/modelReport.js";
import DatasetAnalysis from "../models/modelDatasetAnalysis.js";
import MarketSignal from "../models/modelMarketSignal.js";
import FileRecord from "../models/modelFile.js";
import Job from "../models/modelJob.js";
import Subscription from "../models/modelSubscription.js";
import Payment from "../models/modelPayment.js";
import { assertSameTenant } from "./tenantGuard.js";
import storageService from "./integrations/storageService.js";
import { generateRandomToken, sha256, timingSafeEqualHex } from "../utils/hash.js";
import { getPagination, pageMeta } from "../utils/queryHelpers.js";
import { fail } from "../utils/fail.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const CONFIRMATION_TTL_MS = 24 * 60 * 60 * 1000;

const appendHistory = (doc, to, changedBy, reason = "") => {
  doc.statusHistory.push({
    from: doc.status,
    to,
    changedBy: changedBy || null,
    reason,
    at: new Date(),
  });
  doc.status = to;
};

/**
 * Q10 #8: Checks legal & financial retention obligations before allowing destructive deletion.
 */
const checkLegalFinancialObligations = async (organizationId, scope) => {
  const obligations = [];

  if (scope === "organization") {
    const activeSubs = await Subscription.forTenant(
      organizationId,
    ).countDocuments({ isLive: true });
    if (activeSubs > 0) {
      obligations.push("active_subscription_must_be_cancelled_first");
    }

    const recentPaid = await Payment.forTenant(organizationId).countDocuments({
      status: "paid",
    });
    if (recentPaid > 0) {
      obligations.push("financial_records_retention_obligation");
    }
  }

  return {
    checkedAt: new Date(),
    passed: obligations.length === 0,
    blockedReason:
      obligations.length > 0
        ? `Deletion blocked by legal/financial obligations: ${obligations.join(", ")}`
        : null,
    obligations,
  };
};

// ─── Execute Export Job (Q10: 7-day auto-expiry, signed protected link) ───

export const executeExportDataRequest = async ({
  organizationId,
  requestId,
  actorId,
}) => {
  const reqDoc = await DataRequest.forTenant(organizationId).findById(requestId);
  if (!reqDoc) throw fail("Data request not found", 404);

  appendHistory(reqDoc, "processing", actorId, "Starting organization data export");
  reqDoc.attempts += 1;
  await reqDoc.save();

  try {
    const bizFilter = reqDoc.targetBusinessId
      ? { _id: reqDoc.targetBusinessId }
      : {};
    const scopedBizFilter = reqDoc.targetBusinessId
      ? { businessId: reqDoc.targetBusinessId }
      : {};

    const [
      organization,
      businesses,
      facts,
      products,
      channels,
      costItems,
      plans,
      checkIns,
      decisions,
      reports,
    ] = await Promise.all([
      Organization.findById(organizationId),
      Business.forTenant(organizationId).find(bizFilter),
      Fact.forTenant(organizationId).find(scopedBizFilter),
      Product.forTenant(organizationId).find(scopedBizFilter),
      MarketingChannel.forTenant(organizationId).find(scopedBizFilter),
      CostItem.forTenant(organizationId).find(scopedBizFilter),
      ActionPlan.forTenant(organizationId).find(scopedBizFilter),
      CheckIn.forTenant(organizationId).find(scopedBizFilter),
      DecisionLog.forTenant(organizationId).find(scopedBizFilter),
      Report.forTenant(organizationId).find(scopedBizFilter),
    ]);

    const exportBundle = {
      exportedAt: new Date().toISOString(),
      scope: reqDoc.scope,
      organization: organization ? organization.toJSON() : null,
      businesses: businesses.map((d) => d.toJSON()),
      facts: facts.map((d) => d.toJSON()),
      products: products.map((d) => d.toJSON()),
      marketingChannels: channels.map((d) => d.toJSON()),
      costItems: costItems.map((d) => d.toJSON()),
      actionPlans: plans.map((d) => d.toJSON()),
      checkIns: checkIns.map((d) => d.toJSON()),
      decisionLogs: decisions.map((d) => d.toJSON()),
      reports: reports.map((d) => d.toJSON()),
    };

    const buffer = Buffer.from(JSON.stringify(exportBundle, null, 2), "utf8");
    const originalName = `rita-export-${reqDoc.scope}-${Date.now()}.json`;

    const storage = await storageService.uploadBuffer({
      buffer,
      folder: `rita/${organizationId}/exports`,
      resourceType: "raw",
      mimeType: "application/json",
      originalName,
    });

    // Q10 #4: Export files auto-deleted after 7 days (RETENTION_EXPORT_FILE_DAYS) by retentionSweeper
    const expiresAt = new Date(
      Date.now() + env.RETENTION_EXPORT_FILE_DAYS * MS_PER_DAY,
    );

    const fileDoc = await FileRecord.forTenant(organizationId).create({
      businessId: reqDoc.targetBusinessId ?? null,
      uploadedBy: reqDoc.requestedBy,
      purpose: "export",
      originalName,
      mimeType: "application/json",
      sizeBytes: buffer.length,
      storage,
      checksumSha256: sha256(buffer),
      status: "ready",
      retentionUntil: expiresAt,
    });

    reqDoc.exportFileId = fileDoc._id;
    reqDoc.downloadExpiresAt = expiresAt;
    reqDoc.summary = {
      businessesExported: businesses.length,
      factsExported: facts.length,
      sizeBytes: buffer.length,
    };
    appendHistory(reqDoc, "completed", actorId, "Export bundle ready");
    await reqDoc.save();

    if (reqDoc.jobId) {
      await Job.forTenant(organizationId).updateOne(
        { _id: reqDoc.jobId },
        {
          $set: {
            status: "succeeded",
            progress: 100,
            finishedAt: new Date(),
            resultRef: { kind: "File", id: String(fileDoc._id) },
          },
        },
      );
    }

    return reqDoc.toJSON();
  } catch (err) {
    reqDoc.error = {
      code: "EXPORT_FAILED",
      message: err.message,
      retryable: reqDoc.attempts < reqDoc.maxAttempts,
      failedAt: new Date(),
    };
    appendHistory(reqDoc, "failed", actorId, err.message);
    await reqDoc.save();
    throw err;
  }
};

// ─── Safe Batched Cascade Deletion (Design review §4 / Q10) ───

const executeSafeCascadeDeletion = async ({
  organizationId,
  requestId,
  actorId,
}) => {
  const reqDoc = await DataRequest.forTenant(organizationId).findById(requestId);
  if (!reqDoc) throw fail("Data request not found", 404);

  appendHistory(reqDoc, "processing", actorId, "Executing safe batched deletion");
  reqDoc.attempts += 1;
  await reqDoc.save();

  try {
    const bizFilter = reqDoc.targetBusinessId
      ? { businessId: reqDoc.targetBusinessId }
      : {};

    // Delete physical files from storage FIRST (R-06)
    const files = await FileRecord.forTenant(organizationId).find({
      ...bizFilter,
      status: { $ne: "deleted" },
    });
    for (const f of files) {
      await storageService.deleteFile(f.storage);
      await FileRecord.forTenant(organizationId).updateOne(
        { _id: f._id },
        { $set: { status: "deleted", deletedAt: new Date() } },
      );
    }

    // Batched deletion of scoped operational collections (never one giant transaction)
    const conversations = await Conversation.forTenant(organizationId)
      .find(bizFilter)
      .select("_id");
    const convIds = conversations.map((c) => c._id);

    const deletionCounts = {};
    if (convIds.length > 0) {
      deletionCounts.messages = (
        await Message.forTenant(organizationId).deleteMany({
          conversationId: { $in: convIds },
        })
      ).deletedCount;
    }

    deletionCounts.conversations = (
      await Conversation.forTenant(organizationId).deleteMany(bizFilter)
    ).deletedCount;
    deletionCounts.facts = (
      await Fact.forTenant(organizationId).deleteMany(bizFilter)
    ).deletedCount;
    deletionCounts.products = (
      await Product.forTenant(organizationId).deleteMany(bizFilter)
    ).deletedCount;
    deletionCounts.channels = (
      await MarketingChannel.forTenant(organizationId).deleteMany(bizFilter)
    ).deletedCount;
    deletionCounts.costItems = (
      await CostItem.forTenant(organizationId).deleteMany(bizFilter)
    ).deletedCount;
    deletionCounts.actionPlans = (
      await ActionPlan.forTenant(organizationId).deleteMany(bizFilter)
    ).deletedCount;
    deletionCounts.checkIns = (
      await CheckIn.forTenant(organizationId).deleteMany(bizFilter)
    ).deletedCount;
    deletionCounts.decisions = (
      await DecisionLog.forTenant(organizationId).deleteMany(bizFilter)
    ).deletedCount;
    deletionCounts.datasetAnalyses = (
      await DatasetAnalysis.forTenant(organizationId).deleteMany(bizFilter)
    ).deletedCount;
    deletionCounts.marketSignals = (
      await MarketSignal.forTenant(organizationId).deleteMany(bizFilter)
    ).deletedCount;

    // Soft-delete reports & businesses (keep immutable audit trail intact)
    const now = new Date();
    await Report.forTenant(organizationId).updateMany(bizFilter, {
      $set: { isDeleted: true, deletedAt: now },
    });

    if (reqDoc.scope === "business" && reqDoc.targetBusinessId) {
      await Business.forTenant(organizationId).updateOne(
        { _id: reqDoc.targetBusinessId },
        { $set: { isDeleted: true, deletedAt: now } },
      );
    } else if (reqDoc.scope === "organization") {
      await Business.forTenant(organizationId).updateMany(
        {},
        { $set: { isDeleted: true, deletedAt: now } },
      );
      await Organization.updateOne(
        { _id: organizationId },
        { $set: { status: "deleted" } },
      );
    }

    // Computations are immutable by schema; record count for transparency
    deletionCounts.filesDeletedFromStorage = files.length;
    deletionCounts.immutableComputationsRetained = await Computation.forTenant(
      organizationId,
    ).countDocuments(bizFilter);

    reqDoc.summary = deletionCounts;
    appendHistory(reqDoc, "completed", actorId, "Safe deletion completed");
    await reqDoc.save();

    if (reqDoc.jobId) {
      await Job.forTenant(organizationId).updateOne(
        { _id: reqDoc.jobId },
        { $set: { status: "succeeded", progress: 100, finishedAt: new Date() } },
      );
    }

    return reqDoc.toJSON();
  } catch (err) {
    reqDoc.error = {
      code: "DELETION_FAILED",
      message: err.message,
      retryable: reqDoc.attempts < reqDoc.maxAttempts,
      failedAt: new Date(),
    };
    appendHistory(reqDoc, "failed", actorId, err.message);
    await reqDoc.save();
    throw err;
  }
};

// ─── Public Service Entry Points ───

export const createDataRequest = async ({
  organizationId,
  userId,
  payload,
}) => {
  if (payload.scope === "business") {
    if (!payload.targetBusinessId) {
      throw fail("targetBusinessId is required when scope is 'business'", 400);
    }
    await assertSameTenant(Business, payload.targetBusinessId, {
      organizationId,
      label: "Business",
    });
  }

  const jobDoc = await Job.forTenant(organizationId).create({
    businessId: payload.targetBusinessId ?? null,
    requestedBy: userId,
    type: payload.type === "export" ? "data_export" : "data_deletion",
    status: "queued",
    timeoutMs: 120000,
  });

  if (payload.type === "export") {
    const reqDoc = await DataRequest.forTenant(organizationId).create({
      requestedBy: userId,
      type: "export",
      scope: payload.scope,
      targetBusinessId: payload.targetBusinessId ?? null,
      status: "queued",
      jobId: jobDoc._id,
      statusHistory: [
        { from: null, to: "requested", changedBy: userId, reason: "Export requested" },
        { from: "requested", to: "queued", changedBy: userId, reason: "Queued export job" },
      ],
    });

    const completed = await executeExportDataRequest({
      organizationId,
      requestId: reqDoc._id,
      actorId: userId,
    });

    return { dataRequest: completed };
  }

  // Deletion workflow: check legal/financial obligations first (Q10 #8)
  const retentionCheck = await checkLegalFinancialObligations(
    organizationId,
    payload.scope,
  );

  if (!retentionCheck.passed) {
    const rejected = await DataRequest.forTenant(organizationId).create({
      requestedBy: userId,
      type: "deletion",
      scope: payload.scope,
      targetBusinessId: payload.targetBusinessId ?? null,
      status: "rejected",
      retentionCheck,
      jobId: jobDoc._id,
      statusHistory: [
        { from: null, to: "requested", changedBy: userId, reason: "Deletion requested" },
        {
          from: "requested",
          to: "rejected",
          changedBy: userId,
          reason: retentionCheck.blockedReason,
        },
      ],
    });

    await Job.forTenant(organizationId).updateOne(
      { _id: jobDoc._id },
      { $set: { status: "cancelled", finishedAt: new Date() } },
    );

    return { dataRequest: rejected.toJSON() };
  }

  const confirmationToken = generateRandomToken(24);
  const tokenHash = sha256(confirmationToken);
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);

  const reqDoc = await DataRequest.forTenant(organizationId).create({
    requestedBy: userId,
    type: "deletion",
    scope: payload.scope,
    targetBusinessId: payload.targetBusinessId ?? null,
    status: "awaiting_confirmation",
    confirmation: { tokenHash, expiresAt },
    retentionCheck,
    jobId: jobDoc._id,
    statusHistory: [
      { from: null, to: "requested", changedBy: userId, reason: "Deletion requested" },
      {
        from: "requested",
        to: "awaiting_confirmation",
        changedBy: userId,
        reason: "Awaiting explicit owner confirmation",
      },
    ],
  });

  return {
    dataRequest: reqDoc.toJSON(),
    confirmationToken,
    confirmationExpiresAt: expiresAt,
  };
};

export const confirmDeletionRequest = async ({
  organizationId,
  requestId,
  userId,
  confirmationToken,
}) => {
  const reqDoc = await DataRequest.forTenant(organizationId)
    .findById(requestId)
    .select("+confirmation.tokenHash");

  if (!reqDoc || reqDoc.type !== "deletion") {
    throw fail("Deletion request not found", 404);
  }
  if (reqDoc.status !== "awaiting_confirmation") {
    throw fail(
      `Deletion request cannot be confirmed in status '${reqDoc.status}'`,
      400,
    );
  }
  if (
    !reqDoc.confirmation?.expiresAt ||
    reqDoc.confirmation.expiresAt <= new Date()
  ) {
    appendHistory(reqDoc, "expired", userId, "Confirmation window expired");
    await reqDoc.save();
    throw fail("Confirmation token has expired", 410);
  }

  const incomingHash = sha256(confirmationToken);
  if (!timingSafeEqualHex(incomingHash, reqDoc.confirmation.tokenHash)) {
    throw fail("Invalid confirmation token", 403);
  }

  reqDoc.confirmation.confirmedBy = userId;
  reqDoc.confirmation.confirmedAt = new Date();
  appendHistory(reqDoc, "confirmed", userId, "Owner confirmed deletion");
  await reqDoc.save();

  return executeSafeCascadeDeletion({
    organizationId,
    requestId: reqDoc._id,
    actorId: userId,
  });
};

export const cancelDataRequest = async ({
  organizationId,
  requestId,
  userId,
}) => {
  const reqDoc = await DataRequest.forTenant(organizationId).findById(requestId);
  if (!reqDoc) throw fail("Data request not found", 404);
  if (
    !["requested", "awaiting_confirmation", "queued"].includes(reqDoc.status)
  ) {
    throw fail(`Cannot cancel request in status '${reqDoc.status}'`, 400);
  }

  appendHistory(reqDoc, "cancelled", userId, "Cancelled by authorized user");
  await reqDoc.save();
  return reqDoc.toJSON();
};

export const listDataRequests = async (organizationId, query = {}) => {
  const { page, limit, skip } = getPagination(query, 20, 100);
  const filter = {};
  if (query.type) filter.type = query.type;
  if (query.status) filter.status = query.status;

  const [requests, total] = await Promise.all([
    DataRequest.forTenant(organizationId)
      .find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    DataRequest.forTenant(organizationId).countDocuments(filter),
  ]);

  return {
    dataRequests: requests.map((r) => r.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const getExportDownloadUrl = async ({ organizationId, requestId }) => {
  const reqDoc = await DataRequest.forTenant(organizationId).findById(requestId);
  if (!reqDoc || reqDoc.type !== "export" || reqDoc.status !== "completed") {
    throw fail("Completed export request not found", 404);
  }
  if (!reqDoc.downloadExpiresAt || reqDoc.downloadExpiresAt <= new Date()) {
    appendHistory(reqDoc, "expired", null, "Export download link expired");
    await reqDoc.save();
    throw fail("Export file has expired", 410);
  }

  const file = await FileRecord.forTenant(organizationId).findOne({
    _id: reqDoc.exportFileId,
    status: { $ne: "deleted" },
  });
  if (!file) {
    throw fail("Export file is no longer available", 410);
  }

  return {
    requestId: String(reqDoc._id),
    originalName: file.originalName,
    signedUrl: storageService.getSignedUrl(file.storage, 180),
    expiresInSeconds: 180,
    retentionExpiresAt: reqDoc.downloadExpiresAt,
  };
};
