import env from "../config/env.js";
import Report from "../models/modelReport.js";
import Computation from "../models/modelComputation.js";
import ActionPlan from "../models/modelActionPlan.js";
import FileRecord from "../models/modelFile.js";
import Job from "../models/modelJob.js";
import ReviewQueueItem from "../models/modelReviewQueueItem.js";
import Organization from "../models/modelOrganization.js";
import { assertSameTenant } from "./tenantGuard.js";
import storageService from "./integrations/storageService.js";
import { createNotification } from "./notificationService.js";
import { buildReportPayload } from "../core/reports/payloadBuilder.js";
import { buildDocxBuffer } from "../core/reports/docxBuilder.js";
import { renderPdfBuffer } from "../core/reports/pdfRenderer.js";
import { generateRandomToken, sha256 } from "../utils/hash.js";
import { ORG_ROLES } from "../utils/userRoles.js";
import { getPagination, pageMeta } from "../utils/queryHelpers.js";
import { fail } from "../utils/fail.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const exportReport = async ({
  organizationId,
  business,
  userId,
  payload,
}) => {
  const businessId = business._id;

  // Enforce monthly reports quota
  const org = await Organization.findById(organizationId);
  const monthlyLimit = org?.planLimits?.reportsPerMonth ?? 30;
  const startOfMonth = new Date(
    Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1),
  );
  const usedThisMonth = await Report.forTenant(organizationId).countDocuments({
    createdAt: { $gte: startOfMonth },
  });
  if (usedThisMonth >= monthlyLimit) {
    throw fail("Monthly report export quota exceeded for this organization", 429);
  }

  // R-02: validate cross-tenant references
  await assertSameTenant(Computation, payload.includedComputationIds, {
    organizationId,
    businessId,
    label: "Computation",
  });

  if (payload.includedPlanId) {
    await assertSameTenant(ActionPlan, payload.includedPlanId, {
      organizationId,
      businessId,
      label: "ActionPlan",
    });
  }

  const [computations, actionPlan] = await Promise.all([
    Computation.forTenant(organizationId).find({
      _id: { $in: payload.includedComputationIds },
      businessId,
    }),
    payload.includedPlanId
      ? ActionPlan.forTenant(organizationId).findOne({
          _id: payload.includedPlanId,
          businessId,
        })
      : null,
  ]);

  const built = buildReportPayload({
    business: business.toJSON(),
    computations: computations.map((c) => c.toJSON()),
    actionPlan: actionPlan ? actionPlan.toJSON() : null,
    locale: payload.locale || business.locale || "en",
  });

  // Zero-Hallucination Export Gate (Database design §3.21)
  if (!built.passedGate) {
    throw fail(
      "Report export blocked: includes failed or unverified computation metrics",
      422,
      { trustSummary: built.trustSummary },
    );
  }

  const jobDoc = await Job.forTenant(organizationId).create({
    businessId,
    requestedBy: userId,
    type: "report_render",
    status: "running",
    startedAt: new Date(),
    timeoutMs: 60000,
  });

  const format = payload.format;
  const buffer =
    format === "docx"
      ? await buildDocxBuffer(built.payload)
      : await renderPdfBuffer(built.payload);

  const mimeType =
    format === "docx"
      ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      : "application/pdf";
  const originalName = `rita-report-${Date.now()}.${format}`;

  const storage = await storageService.uploadBuffer({
    buffer,
    folder: `rita/${organizationId}/reports`,
    resourceType: "raw",
    mimeType,
    originalName,
  });

  const fileDoc = await FileRecord.forTenant(organizationId).create({
    businessId,
    uploadedBy: userId,
    purpose: "report",
    originalName,
    mimeType,
    sizeBytes: buffer.length,
    storage,
    checksumSha256: sha256(buffer),
    status: "ready",
    retentionUntil: null,
  });

  const requireReview = Boolean(payload.requireReview);

  const reportDoc = await Report.forTenant(organizationId).create({
    businessId,
    requestedBy: userId,
    format,
    locale: built.payload.locale,
    status: "ready",
    includedComputationIds: payload.includedComputationIds,
    includedPlanId: payload.includedPlanId ?? null,
    payloadHash: built.payloadHash,
    trustSummary: built.trustSummary,
    fileId: fileDoc._id,
    jobId: jobDoc._id,
    review: requireReview
      ? { required: true, status: "pending" }
      : { required: false, status: null },
  });

  if (requireReview) {
    await ReviewQueueItem.forTenant(organizationId).create({
      reportId: reportDoc._id,
      status: "pending",
      priority: payload.reviewPriority || "normal",
    });
  }

  await Job.forTenant(organizationId).updateOne(
    { _id: jobDoc._id },
    {
      $set: {
        status: "succeeded",
        progress: 100,
        finishedAt: new Date(),
        resultRef: { kind: "Report", id: String(reportDoc._id) },
      },
    },
  );

  await createNotification({
    userId,
    organizationId,
    scope: "org",
    type: "report_ready",
    titleKey: "notifications.report_ready.title",
    bodyKey: "notifications.report_ready.body",
    params: { format, businessName: business.name },
    link: { kind: "Report", id: String(reportDoc._id) },
  });

  return {
    report: reportDoc.toJSON(),
    file: fileDoc.toJSON(),
  };
};

export const listReports = async (organizationId, businessId, query = {}) => {
  const { page, limit, skip } = getPagination(query, 20, 100);
  const filter = { businessId, isDeleted: false };
  if (query.format) filter.format = query.format;
  if (query.status) filter.status = query.status;

  const [reports, total] = await Promise.all([
    Report.forTenant(organizationId)
      .find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Report.forTenant(organizationId).countDocuments(filter),
  ]);

  return {
    reports: reports.map((r) => r.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const downloadReport = async (organizationId, businessId, reportId) => {
  const report = await Report.forTenant(organizationId).findOne({
    _id: reportId,
    businessId,
    isDeleted: false,
  });
  if (!report || !report.fileId) {
    throw fail("Report not found", 404);
  }
  const file = await FileRecord.forTenant(organizationId).findOne({
    _id: report.fileId,
    status: { $ne: "deleted" },
  });
  if (!file) {
    throw fail("Report file unavailable", 404);
  }

  await Report.forTenant(organizationId).updateOne(
    { _id: report._id },
    { $inc: { downloadCount: 1 } },
  );

  return {
    reportId: String(report._id),
    originalName: file.originalName,
    mimeType: file.mimeType,
    signedUrl: storageService.getSignedUrl(file.storage, 300, {
      originalName: file.originalName,
      format: report.format,
    }),
    expiresInSeconds: 300,
  };
};

export const createShareLink = async ({
  organizationId,
  businessId,
  reportId,
  userId,
  expiresInDays = 7,
}) => {
  const report = await Report.forTenant(organizationId).findOne({
    _id: reportId,
    businessId,
    isDeleted: false,
  });
  if (!report || report.status !== "ready") {
    throw fail("Report not found or not ready", 404);
  }

  const rawToken = generateRandomToken(32);
  const tokenHash = sha256(rawToken);
  const expiresAt = new Date(Date.now() + expiresInDays * MS_PER_DAY);

  report.shareLinks.push({
    tokenHash,
    expiresAt,
    createdBy: userId,
  });
  await report.save();

  return {
    shareToken: rawToken,
    shareUrl: `${env.APP_BASE_URL}/shared/reports/${rawToken}`,
    expiresAt,
  };
};

export const accessSharedReport = async (rawToken) => {
  const tokenHash = sha256(rawToken);
  // R-01: pre-tenant lookup derives organizationId strictly from the report record
  const report = await Report.unscoped("report_share_link_access").findOne({
    "shareLinks.tokenHash": tokenHash,
    isDeleted: false,
    status: "ready",
  });

  if (!report) {
    throw fail("Shared report link is invalid or expired", 404);
  }

  const link = report.shareLinks.find((l) => l.tokenHash === tokenHash);
  if (!link || link.revokedAt || link.expiresAt <= new Date()) {
    throw fail("Shared report link is invalid or expired", 404);
  }

  const file = await FileRecord.forTenant(report.organizationId).findOne({
    _id: report.fileId,
    status: { $ne: "deleted" },
  });
  if (!file) {
    throw fail("Shared report file unavailable", 404);
  }

  await Report.forTenant(report.organizationId).updateOne(
    { _id: report._id },
    { $inc: { downloadCount: 1 } },
  );

  return {
    format: report.format,
    locale: report.locale,
    signedUrl: storageService.getSignedUrl(file.storage, 180, {
      originalName: file.originalName,
      format: report.format,
    }),
    expiresInSeconds: 180,
  };
};

export const deleteReport = async ({
  organizationId,
  businessId,
  reportId,
  actorUserId,
  actorRole,
}) => {
  const report = await Report.forTenant(organizationId).findOne({
    _id: reportId,
    businessId,
    isDeleted: false,
  });
  if (!report) {
    throw fail("Report not found", 404);
  }

  const isOwnerOrAdmin =
    actorRole === ORG_ROLES.OWNER || actorRole === ORG_ROLES.ADMIN;
  if (!isOwnerOrAdmin && String(report.requestedBy) !== String(actorUserId)) {
    throw fail("You can only delete your own reports", 403);
  }

  const now = new Date();
  report.isDeleted = true;
  report.deletedAt = now;
  for (const link of report.shareLinks) {
    if (!link.revokedAt) link.revokedAt = now;
  }
  await report.save();

  return { deletedReportId: String(report._id) };
};
