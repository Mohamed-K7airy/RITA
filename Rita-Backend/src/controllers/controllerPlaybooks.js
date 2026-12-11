import asyncWrapper from "../middleware/asyncWrapper.js";
import * as playbookService from "../services/playbookService.js";
import { send } from "../utils/respond.js";

// ─── Playbook Handlers (Global Read-Only + Business Recommendation) ───

const listPlaybooks = asyncWrapper(async (req, res) => {
  const data = await playbookService.listPlaybooks(req.query);
  send(res, data);
});

const getPlaybook = asyncWrapper(async (req, res) => {
  const version = req.query.version ? Number(req.query.version) : null;
  const playbook = await playbookService.getPlaybook(
    req.params.playbookId,
    version,
  );
  send(res, playbook);
});

const getRecommended = asyncWrapper(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 5, 1), 20);
  const recommendations = await playbookService.recommendPlaybooksForBusiness(
    req.tenant.organizationId,
    req.business._id,
    limit,
  );
  send(res, recommendations);
});

export default {
  listPlaybooks,
  getPlaybook,
  getRecommended,
};
