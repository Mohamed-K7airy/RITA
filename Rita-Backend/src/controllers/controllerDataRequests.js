import asyncWrapper from "../middleware/asyncWrapper.js";
import * as dataRequestService from "../services/dataRequestService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { assertId } from "../utils/queryHelpers.js";
import { send } from "../utils/respond.js";

const listRequests = asyncWrapper(async (req, res) => {
  const data = await dataRequestService.listDataRequests(
    req.tenant.organizationId,
    req.query,
  );
  send(res, data);
});

const createRequest = asyncWrapper(async (req, res) => {
  const result = await dataRequestService.createDataRequest({
    organizationId: req.tenant.organizationId,
    userId: req.currentUser.id,
    payload: req.body,
  });

  await logActivity({
    req,
    action:
      result.dataRequest.status === "rejected"
        ? ACTIONS.DATA_REQUEST_REJECT
        : ACTIONS.DATA_REQUEST_CREATE,
    resource: { kind: "DataRequest", id: result.dataRequest._id },
    changes: {
      after: {
        type: result.dataRequest.type,
        scope: result.dataRequest.scope,
        status: result.dataRequest.status,
      },
    },
  });

  send(res, result, 201);
});

const confirmDeletion = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "dataRequest id");
  const dataRequest = await dataRequestService.confirmDeletionRequest({
    organizationId: req.tenant.organizationId,
    requestId: req.params.id,
    userId: req.currentUser.id,
    confirmationToken: req.body.confirmationToken,
  });

  await logActivity({
    req,
    action: ACTIONS.DATA_REQUEST_CONFIRM,
    resource: { kind: "DataRequest", id: dataRequest._id },
    changes: { after: { status: dataRequest.status, summary: dataRequest.summary } },
  });

  send(res, dataRequest);
});

const cancelRequest = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "dataRequest id");
  const dataRequest = await dataRequestService.cancelDataRequest({
    organizationId: req.tenant.organizationId,
    requestId: req.params.id,
    userId: req.currentUser.id,
  });

  await logActivity({
    req,
    action: ACTIONS.DATA_REQUEST_CANCEL,
    resource: { kind: "DataRequest", id: dataRequest._id },
  });

  send(res, dataRequest);
});

const downloadExport = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "dataRequest id");
  const data = await dataRequestService.getExportDownloadUrl({
    organizationId: req.tenant.organizationId,
    requestId: req.params.id,
  });
  send(res, data);
});

export default {
  listRequests,
  createRequest,
  confirmDeletion,
  cancelRequest,
  downloadExport,
};
