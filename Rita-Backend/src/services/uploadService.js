import env from "../config/env.js";
import FileRecord from "../models/modelFile.js";
import DatasetAnalysis from "../models/modelDatasetAnalysis.js";
import Job from "../models/modelJob.js";
import storageService from "./integrations/storageService.js";
import { QUEUE_NAMES, getQueue } from "../jobs/queues.js";
import { processDatasetAnalysisJob } from "../jobs/workers/analysisWorker.js";
import { sha256 } from "../utils/hash.js";
import { ORG_ROLES } from "../utils/userRoles.js";
import { getPagination, pageMeta } from "../utils/queryHelpers.js";
import { fail } from "../utils/fail.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const uploadAndAnalyzeSales = async ({
  organizationId,
  business,
  userId,
  verifiedFile,
}) => {
  const checksumSha256 = sha256(verifiedFile.buffer);

  const storage = await storageService.uploadBuffer({
    buffer: verifiedFile.buffer,
    folder: `rita/${organizationId}/sales`,
    resourceType: "raw",
    mimeType: verifiedFile.mimeType,
    originalName: verifiedFile.originalName,
  });

  // Q10: Temporary/raw sales uploads retained for RETENTION_TEMP_FILE_DAYS (default 30d), cleaned by retentionSweeper (R-06)
  const retentionUntil = new Date(
    Date.now() + env.RETENTION_TEMP_FILE_DAYS * MS_PER_DAY,
  );

  let fileDoc;
  try {
    fileDoc = await FileRecord.forTenant(organizationId).create({
      businessId: business._id,
      uploadedBy: userId,
      purpose: "sales_upload",
      originalName: verifiedFile.originalName,
      mimeType: verifiedFile.mimeType,
      sizeBytes: verifiedFile.sizeBytes,
      storage,
      checksumSha256,
      status: "uploaded",
      retentionUntil,
    });
  } catch (err) {
    // Cleanup uploaded storage object if DB write fails
    await storageService.deleteFile(storage).catch(() => {});
    throw err;
  }

  const jobDoc = await Job.forTenant(organizationId).create({
    businessId: business._id,
    requestedBy: userId,
    type: "dataset_analysis",
    status: "queued",
    inputRef: { kind: "File", id: String(fileDoc._id) },
    timeoutMs: 120000,
  });

  const analysisDoc = await DatasetAnalysis.forTenant(organizationId).create({
    businessId: business._id,
    fileId: fileDoc._id,
    jobId: jobDoc._id,
    status: "queued",
  });

  const jobPayload = {
    organizationId: String(organizationId),
    businessId: String(business._id),
    businessCurrency: business.baseCurrency,
    fileId: String(fileDoc._id),
    analysisId: String(analysisDoc._id),
    jobId: String(jobDoc._id),
    userId: String(userId),
  };

  const queue = getQueue(QUEUE_NAMES.DATASET_ANALYSIS);
  if (queue) {
    const bullJob = await queue.add("analyze-sales", jobPayload, {
      attempts: 3,
      backoff: { type: "exponential", delay: 2000 },
    });
    await Job.forTenant(organizationId).updateOne(
      { _id: jobDoc._id },
      { $set: { bullJobId: String(bullJob.id) } },
    );
  } else {
    // Inline execution when Redis/BullMQ is not configured (dev/test)
    await processDatasetAnalysisJob(jobPayload);
  }

  const [freshFile, freshAnalysis, freshJob] = await Promise.all([
    FileRecord.forTenant(organizationId).findById(fileDoc._id),
    DatasetAnalysis.forTenant(organizationId).findById(analysisDoc._id),
    Job.forTenant(organizationId).findById(jobDoc._id),
  ]);

  return {
    file: freshFile.toJSON(),
    analysis: freshAnalysis.toJSON(),
    job: freshJob.toJSON(),
  };
};

export const listUploads = async (organizationId, businessId, query = {}) => {
  const { page, limit, skip } = getPagination(query, 20, 100);
  const filter = { businessId, status: { $ne: "deleted" } };
  if (query.purpose) filter.purpose = query.purpose;

  const [files, total] = await Promise.all([
    FileRecord.forTenant(organizationId)
      .find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    FileRecord.forTenant(organizationId).countDocuments(filter),
  ]);

  return {
    files: files.map((f) => f.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const getUploadWithAnalysis = async (
  organizationId,
  businessId,
  fileId,
) => {
  const file = await FileRecord.forTenant(organizationId).findOne({
    _id: fileId,
    businessId,
    status: { $ne: "deleted" },
  });
  if (!file) {
    throw fail("Upload not found", 404);
  }

  const analysis = await DatasetAnalysis.forTenant(organizationId).findOne({
    fileId: file._id,
    businessId,
  });

  return {
    file: file.toJSON(),
    analysis: analysis ? analysis.toJSON() : null,
  };
};

export const getSignedDownload = async (organizationId, businessId, fileId) => {
  const file = await FileRecord.forTenant(organizationId).findOne({
    _id: fileId,
    businessId,
    status: { $ne: "deleted" },
  });
  if (!file) {
    throw fail("Upload not found", 404);
  }

  const signedUrl = storageService.getSignedUrl(file.storage, 300);
  return {
    fileId: String(file._id),
    originalName: file.originalName,
    mimeType: file.mimeType,
    signedUrl,
    expiresInSeconds: 300,
  };
};

export const deleteUpload = async ({
  organizationId,
  businessId,
  fileId,
  actorUserId,
  actorRole,
}) => {
  const file = await FileRecord.forTenant(organizationId).findOne({
    _id: fileId,
    businessId,
    status: { $ne: "deleted" },
  });
  if (!file) {
    throw fail("Upload not found", 404);
  }

  // Architecture §6: analyst can delete ONLY own uploads; owner/admin can delete any
  const isOwnerOrAdmin =
    actorRole === ORG_ROLES.OWNER || actorRole === ORG_ROLES.ADMIN;
  if (!isOwnerOrAdmin && String(file.uploadedBy) !== String(actorUserId)) {
    throw fail("You can only delete your own uploads", 403);
  }

  // Delete physical object FIRST, then mark metadata deleted (R-06)
  await storageService.deleteFile(file.storage);
  file.status = "deleted";
  file.deletedAt = new Date();
  await file.save();

  return {
    deletedFileId: String(file._id),
    deletedAt: file.deletedAt,
  };
};

export const listJobs = async (organizationId, businessId, query = {}) => {
  const { page, limit, skip } = getPagination(query, 20, 100);
  const filter = { businessId };
  if (query.type) filter.type = query.type;
  if (query.status) filter.status = query.status;

  const [jobs, total] = await Promise.all([
    Job.forTenant(organizationId)
      .find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Job.forTenant(organizationId).countDocuments(filter),
  ]);

  return {
    jobs: jobs.map((j) => j.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const getJob = async (organizationId, businessId, jobId) => {
  const job = await Job.forTenant(organizationId).findOne({
    _id: jobId,
    businessId,
  });
  if (!job) {
    throw fail("Job not found", 404);
  }
  return job.toJSON();
};
