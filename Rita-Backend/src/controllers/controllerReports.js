import asyncWrapper from "../middleware/asyncWrapper.js";
import * as reportService from "../services/reportService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { assertId } from "../utils/queryHelpers.js";
import { send } from "../utils/respond.js";

const listReports = asyncWrapper(async (req, res) => {
  const data = await reportService.listReports(
    req.tenant.organizationId,
    req.business._id,
    req.query,
  );
  send(res, data);
});

const exportReport = asyncWrapper(async (req, res) => {
  const result = await reportService.exportReport({
    organizationId: req.tenant.organizationId,
    business: req.business,
    userId: req.currentUser.id,
    payload: req.body,
  });

  await logActivity({
    req,
    action: ACTIONS.REPORT_EXPORT,
    resource: { kind: "Report", id: result.report._id },
    changes: {
      after: { format: result.report.format, locale: result.report.locale },
    },
  });

  send(res, result, 201);
});

const downloadReport = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "report id");
  const data = await reportService.downloadReport(
    req.tenant.organizationId,
    req.business._id,
    req.params.id,
  );
  send(res, data);
});

const shareReport = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "report id");
  const data = await reportService.createShareLink({
    organizationId: req.tenant.organizationId,
    businessId: req.business._id,
    reportId: req.params.id,
    userId: req.currentUser.id,
    expiresInDays: req.body.expiresInDays,
  });

  await logActivity({
    req,
    action: ACTIONS.REPORT_SHARE,
    resource: { kind: "Report", id: req.params.id },
  });

  send(res, data, 201);
});

const deleteReport = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "report id");
  const result = await reportService.deleteReport({
    organizationId: req.tenant.organizationId,
    businessId: req.business._id,
    reportId: req.params.id,
    actorUserId: req.currentUser.id,
    actorRole: req.tenant.role,
  });

  await logActivity({
    req,
    action: ACTIONS.REPORT_DELETE,
    resource: { kind: "Report", id: result.deletedReportId },
  });

  send(res, result);
});

const accessShared = asyncWrapper(async (req, res) => {
  const data = await reportService.accessSharedReport(req.params.token);
  send(res, data);
});

export default {
  listReports,
  exportReport,
  downloadReport,
  shareReport,
  deleteReport,
  accessShared,
};
