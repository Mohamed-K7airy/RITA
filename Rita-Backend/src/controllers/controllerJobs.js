import asyncWrapper from "../middleware/asyncWrapper.js";
import * as uploadService from "../services/uploadService.js";
import { assertId } from "../utils/queryHelpers.js";
import { send } from "../utils/respond.js";

// ─── Async Job Status Handlers ───

const listJobs = asyncWrapper(async (req, res) => {
  const data = await uploadService.listJobs(
    req.tenant.organizationId,
    req.business._id,
    req.query,
  );
  send(res, data);
});

const getJob = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "job id");
  const job = await uploadService.getJob(
    req.tenant.organizationId,
    req.business._id,
    req.params.id,
  );
  send(res, job);
});

export default {
  listJobs,
  getJob,
};
