import asyncWrapper from "../middleware/asyncWrapper.js";
import * as activityLogService from "../services/activityLogService.js";
import { ACTIONS } from "../utils/logActivity.js";
import { send } from "../utils/respond.js";

// ─── Audit Log Handlers ───

const getLogs = asyncWrapper(async (req, res) => {
  const data = await activityLogService.listActivityLogs(
    req.tenant.organizationId,
    req.query,
  );
  send(res, data);
});

const getActionTypes = asyncWrapper(async (_req, res) => {
  send(res, Object.values(ACTIONS));
});

const getLog = asyncWrapper(async (req, res) => {
  const log = await activityLogService.getActivityLog(
    req.tenant.organizationId,
    req.params.id,
  );
  send(res, log);
});

export default {
  getLogs,
  getActionTypes,
  getLog,
};
