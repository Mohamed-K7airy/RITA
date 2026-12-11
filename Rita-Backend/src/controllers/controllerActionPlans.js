import asyncWrapper from "../middleware/asyncWrapper.js";
import * as actionPlanService from "../services/actionPlanService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { assertId } from "../utils/queryHelpers.js";
import { send } from "../utils/respond.js";

const listPlans = asyncWrapper(async (req, res) => {
  const data = await actionPlanService.listActionPlans(
    req.tenant.organizationId,
    req.business._id,
    req.query,
  );
  send(res, data);
});

const createPlan = asyncWrapper(async (req, res) => {
  const plan = await actionPlanService.createActionPlan({
    organizationId: req.tenant.organizationId,
    businessId: req.business._id,
    userId: req.currentUser.id,
    payload: req.body,
  });

  await logActivity({
    req,
    action: ACTIONS.PLAN_CREATE,
    resource: { kind: "ActionPlan", id: plan._id },
    changes: { after: { version: plan.version, status: plan.status } },
  });

  send(res, plan, 201);
});

const getPlan = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "plan id");
  const plan = await actionPlanService.getActionPlan(
    req.tenant.organizationId,
    req.business._id,
    req.params.id,
  );
  send(res, plan);
});

const activatePlan = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "plan id");
  const plan = await actionPlanService.activateActionPlan({
    organizationId: req.tenant.organizationId,
    businessId: req.business._id,
    planId: req.params.id,
  });

  await logActivity({
    req,
    action: ACTIONS.PLAN_ACTIVATE,
    resource: { kind: "ActionPlan", id: plan._id },
  });

  send(res, plan);
});

const updateStep = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "plan id");
  const plan = await actionPlanService.updatePlanStep({
    organizationId: req.tenant.organizationId,
    businessId: req.business._id,
    planId: req.params.id,
    stepId: req.params.stepId,
    status: req.body.status,
  });

  await logActivity({
    req,
    action: ACTIONS.PLAN_STEP_UPDATE,
    resource: { kind: "ActionPlan", id: plan._id },
    changes: { after: { stepId: req.params.stepId, status: req.body.status } },
  });

  send(res, plan);
});

export default {
  listPlans,
  createPlan,
  getPlan,
  activatePlan,
  updateStep,
};
