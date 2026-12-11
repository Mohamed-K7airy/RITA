import asyncWrapper from "../middleware/asyncWrapper.js";
import * as marketResearchService from "../services/marketResearchService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { send } from "../utils/respond.js";

const listSignals = asyncWrapper(async (req, res) => {
  const data = await marketResearchService.listMarketSignals(
    req.tenant.organizationId,
    req.business._id,
    req.query,
  );
  send(res, data);
});

const createSignal = asyncWrapper(async (req, res) => {
  const signal = await marketResearchService.recordMarketSignal({
    organizationId: req.tenant.organizationId,
    businessId: req.business._id,
    payload: req.body,
  });

  await logActivity({
    req,
    action: ACTIONS.RESEARCH_CREATE,
    resource: { kind: "MarketSignal", id: signal._id },
    changes: {
      after: { source: signal.source, saturationIndex: signal.saturationIndex },
    },
  });

  send(res, signal, 201);
});

export default {
  listSignals,
  createSignal,
};
