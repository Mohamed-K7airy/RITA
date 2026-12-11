import DatasetAnalysis from "../../models/modelDatasetAnalysis.js";
import FileRecord from "../../models/modelFile.js";
import Job from "../../models/modelJob.js";
import { analyzeSalesDataset } from "../../core/data/salesAnalyzer.js";
import storageService from "../../services/integrations/storageService.js";
import { upsertFacts } from "../../services/factService.js";
import { emitToOrg } from "../../sockets/index.js";

export const processDatasetAnalysisJob = async ({
  organizationId,
  businessId,
  businessCurrency = "USD",
  fileId,
  analysisId,
  jobId,
  userId = null,
}) => {
  await Promise.all([
    Job.forTenant(organizationId).updateOne(
      { _id: jobId },
      {
        $set: { status: "running", startedAt: new Date(), progress: 15 },
        $inc: { attempts: 1 },
      },
    ),
    DatasetAnalysis.forTenant(organizationId).updateOne(
      { _id: analysisId },
      { $set: { status: "processing" } },
    ),
  ]);

  try {
    const fileDoc = await FileRecord.forTenant(organizationId).findOne({
      _id: fileId,
      businessId,
    });
    if (!fileDoc || fileDoc.status === "deleted") {
      throw new Error("Source file is no longer available");
    }

    const buffer = await storageService.downloadBuffer(fileDoc.storage);
    const result = await analyzeSalesDataset({
      buffer,
      mimeType: fileDoc.mimeType,
      currency: businessCurrency,
    });

    let derivedFactIds = [];
    if (result.derivedFacts.length > 0) {
      const factItems = result.derivedFacts.map((df) => ({
        key: df.key,
        valueNumber: df.valueNumber,
        unit: df.unit,
        currency: df.currency ?? null,
        provenanceType: "user_data",
        sourceRef: `sales_upload:${fileDoc.originalName}`,
        confidence: 0.95,
      }));
      const upserted = await upsertFacts({
        organizationId,
        businessId,
        facts: factItems,
        createdBy: userId,
      });
      derivedFactIds = upserted.facts.map((f) => f._id);
    }

    await Promise.all([
      FileRecord.forTenant(organizationId).updateOne(
        { _id: fileId },
        { $set: { status: "ready" } },
      ),
      DatasetAnalysis.forTenant(organizationId).updateOne(
        { _id: analysisId },
        {
          $set: {
            status: "completed",
            period: result.period,
            aggregates: result.aggregates,
            qualityReport: result.qualityReport,
            piiDetected: result.piiDetected,
            derivedFactIds,
          },
        },
      ),
      Job.forTenant(organizationId).updateOne(
        { _id: jobId },
        {
          $set: {
            status: "succeeded",
            progress: 100,
            finishedAt: new Date(),
            resultRef: { kind: "DatasetAnalysis", id: String(analysisId) },
          },
        },
      ),
    ]);

    emitToOrg(organizationId, "job:completed", {
      jobId: String(jobId),
      type: "dataset_analysis",
      analysisId: String(analysisId),
    });

    return { status: "completed", analysisId: String(analysisId) };
  } catch (err) {
    await Promise.all([
      DatasetAnalysis.forTenant(organizationId).updateOne(
        { _id: analysisId },
        {
          $set: {
            status: "failed",
            error: { code: "ANALYSIS_FAILED", message: err.message },
          },
        },
      ),
      Job.forTenant(organizationId).updateOne(
        { _id: jobId },
        {
          $set: {
            status: "failed",
            finishedAt: new Date(),
            error: {
              code: "ANALYSIS_FAILED",
              message: err.message,
              retryable: false,
            },
          },
        },
      ),
    ]);

    emitToOrg(organizationId, "job:failed", {
      jobId: String(jobId),
      type: "dataset_analysis",
      analysisId: String(analysisId),
    });

    throw err;
  }
};
