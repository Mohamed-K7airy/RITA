import asyncWrapper from "../middleware/asyncWrapper.js";
import * as decisionLogService from "../services/decisionLogService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { assertId } from "../utils/queryHelpers.js";
import { send } from "../utils/respond.js";

const listDecisions = asyncWrapper(async (req, res) => {
  const data = await decisionLogService.listDecisions(
    req.tenant.organizationId,
    req.business._id,
    req.query,
  );
  send(res, data);
});

const createDecision = asyncWrapper(async (req, res) => {
  const decision = await decisionLogService.createDecision({
    organizationId: req.tenant.organizationId,
    businessId: req.business._id,
    userId: req.currentUser.id,
    payload: req.body,
  });

  await logActivity({
    req,
    action: ACTIONS.DECISION_CREATE,
    resource: { kind: "DecisionLog", id: decision._id },
    changes: { after: { title: decision.title } },
  });

  send(res, decision, 201);
});

const deleteDecision = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "decision id");
  const result = await decisionLogService.deleteDecision(
    req.tenant.organizationId,
    req.business._id,
    req.params.id,
  );

  await logActivity({
    req,
    action: ACTIONS.DECISION_DELETE,
    resource: { kind: "DecisionLog", id: result.deletedDecisionId },
  });

  send(res, result);
});

export default {
  listDecisions,
  createDecision,
  deleteDecision,
};
