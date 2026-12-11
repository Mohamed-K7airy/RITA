import asyncWrapper from "../middleware/asyncWrapper.js";
import * as factService from "../services/factService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { send } from "../utils/respond.js";

// ─── Versioned Fact Handlers ───

const listFacts = asyncWrapper(async (req, res) => {
  const data = await factService.listCurrentFacts(
    req.tenant.organizationId,
    req.business._id,
    req.query,
  );
  send(res, data);
});

const upsertFacts = asyncWrapper(async (req, res) => {
  const result = await factService.upsertFacts({
    organizationId: req.tenant.organizationId,
    businessId: req.business._id,
    facts: req.body.facts,
    createdBy: req.currentUser.id,
  });

  await logActivity({
    req,
    action: ACTIONS.FACT_UPSERT,
    resource: { kind: "Business", id: req.business._id },
    changes: {
      after: {
        keys: result.facts.map((f) => `${f.key}@v${f.version}`),
        profileVersion: result.profileVersion,
      },
    },
  });

  send(res, result, 201);
});

const getFactHistory = asyncWrapper(async (req, res) => {
  const history = await factService.getFactHistory(
    req.tenant.organizationId,
    req.business._id,
    req.params.key,
  );
  send(res, { key: req.params.key, versions: history });
});

export default {
  listFacts,
  upsertFacts,
  getFactHistory,
};
