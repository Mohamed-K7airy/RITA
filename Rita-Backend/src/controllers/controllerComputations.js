import asyncWrapper from "../middleware/asyncWrapper.js";
import * as computeService from "../services/computeService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { send } from "../utils/respond.js";

// ─── Computation & Optimization Handlers ───

const listComputations = asyncWrapper(async (req, res) => {
  const data = await computeService.listComputations(
    req.tenant.organizationId,
    req.business._id,
    req.query,
  );
  send(res, data);
});

const getComputation = asyncWrapper(async (req, res) => {
  const computation = await computeService.getComputation(
    req.tenant.organizationId,
    req.business._id,
    req.params.id,
  );
  send(res, computation);
});

const runEngine = asyncWrapper(async (req, res) => {
  const inputs = {
    currency: req.business.baseCurrency,
    ...req.body.inputs,
  };

  const result = await computeService.runEngineComputation({
    organizationId: req.tenant.organizationId,
    businessId: req.business._id,
    model: req.body.model,
    inputs,
    useCache: req.body.useCache ?? true,
    persistDerivedFacts: req.body.persistDerivedFacts ?? true,
    userId: req.currentUser.id,
  });

  await logActivity({
    req,
    action: ACTIONS.COMPUTE_ENGINE_RUN,
    resource: { kind: "Computation", id: result.computation._id },
    changes: {
      after: {
        model: result.computation.model,
        cached: result.cached,
      },
    },
  });

  send(res, result, result.cached ? 200 : 201);
});

const runOptimize = asyncWrapper(async (req, res) => {
  const result = await computeService.runOptimization({
    organizationId: req.tenant.organizationId,
    businessId: req.business._id,
    businessCurrency: req.business.baseCurrency,
    model: req.body.model,
    overrides: req.body.overrides ?? {},
    options: req.body.options ?? {},
    useCache: req.body.useCache ?? true,
    persistDerivedFacts: req.body.persistDerivedFacts ?? true,
    userId: req.currentUser.id,
  });

  await logActivity({
    req,
    action: ACTIONS.COMPUTE_OPTIMIZE_RUN,
    resource: { kind: "Computation", id: result.computation._id },
    changes: {
      after: {
        model: result.computation.model,
        solverStatus: result.computation.solverStatus,
        cached: result.cached,
      },
    },
  });

  send(res, result, result.cached ? 200 : 201);
});

export default {
  listComputations,
  getComputation,
  runEngine,
  runOptimize,
};
