import asyncWrapper from "../middleware/asyncWrapper.js";
import * as uploadService from "../services/uploadService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { assertId } from "../utils/queryHelpers.js";
import { send } from "../utils/respond.js";

// ─── Sales Uploads & Dataset Analysis Handlers ───

const listUploads = asyncWrapper(async (req, res) => {
  const data = await uploadService.listUploads(
    req.tenant.organizationId,
    req.business._id,
    req.query,
  );
  send(res, data);
});

const uploadSales = asyncWrapper(async (req, res) => {
  const result = await uploadService.uploadAndAnalyzeSales({
    organizationId: req.tenant.organizationId,
    business: req.business,
    userId: req.currentUser.id,
    verifiedFile: req.verifiedFile,
  });

  await logActivity({
    req,
    action: ACTIONS.UPLOAD_CREATE,
    resource: { kind: "File", id: result.file._id },
    changes: {
      after: {
        originalName: result.file.originalName,
        piiDetected: result.analysis?.piiDetected ?? false,
        analysisStatus: result.analysis?.status,
      },
    },
  });

  send(res, result, 201);
});

const getUpload = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "upload id");
  const data = await uploadService.getUploadWithAnalysis(
    req.tenant.organizationId,
    req.business._id,
    req.params.id,
  );
  send(res, data);
});

const getDownloadUrl = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "upload id");
  const data = await uploadService.getSignedDownload(
    req.tenant.organizationId,
    req.business._id,
    req.params.id,
  );
  send(res, data);
});

const deleteUpload = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "upload id");
  const result = await uploadService.deleteUpload({
    organizationId: req.tenant.organizationId,
    businessId: req.business._id,
    fileId: req.params.id,
    actorUserId: req.currentUser.id,
    actorRole: req.tenant.role,
  });

  await logActivity({
    req,
    action: ACTIONS.UPLOAD_DELETE,
    resource: { kind: "File", id: result.deletedFileId },
  });

  send(res, result);
});

export default {
  listUploads,
  uploadSales,
  getUpload,
  getDownloadUrl,
  deleteUpload,
};
