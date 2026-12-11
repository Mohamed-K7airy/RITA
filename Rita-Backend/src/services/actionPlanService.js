import ActionPlan from "../models/modelActionPlan.js";
import Computation from "../models/modelComputation.js";
import Conversation from "../models/modelConversation.js";
import { assertSameTenant } from "./tenantGuard.js";
import { toDecimal128 } from "../utils/money.js";
import { getPagination, pageMeta } from "../utils/queryHelpers.js";
import { runInTransaction } from "../utils/withTransaction.js";
import { fail } from "../utils/fail.js";

const mapSteps = (steps) =>
  steps.map((s) => ({
    stepId: s.stepId,
    order: s.order,
    title: s.title,
    description: s.description || { en: "", ar: "" },
    playbookId: s.playbookId ?? null,
    playbookVersion: s.playbookVersion ?? null,
    successMetricKey: s.successMetricKey ?? null,
    baselineValue:
      s.baselineValue !== undefined && s.baselineValue !== null
        ? toDecimal128(s.baselineValue)
        : null,
    targetValue:
      s.targetValue !== undefined && s.targetValue !== null
        ? toDecimal128(s.targetValue)
        : null,
    status: s.status || "todo",
  }));

export const createActionPlan = async ({
  organizationId,
  businessId,
  userId,
  payload,
}) => {
  if (payload.sourceComputationIds?.length) {
    await assertSameTenant(Computation, payload.sourceComputationIds, {
      organizationId,
      businessId,
      label: "Computation",
    });
  }
  if (payload.conversationId) {
    await assertSameTenant(Conversation, payload.conversationId, {
      organizationId,
      businessId,
      label: "Conversation",
    });
  }

  const activate = payload.activate === true;

  const plan = await runInTransaction(async (session) => {
    const latest = await ActionPlan.forTenant(organizationId)
      .findOne({ businessId })
      .sort({ version: -1 })
      .session(session);
    const nextVersion = latest ? latest.version + 1 : 1;

    if (activate) {
      // R-14: supersede any previously active plan atomically
      await ActionPlan.forTenant(organizationId)
        .updateMany(
          { businessId, isActive: true },
          { $set: { status: "superseded", isActive: false } },
          { session },
        );
    }

    const [created] = await ActionPlan.create(
      [
        {
          organizationId,
          businessId,
          version: nextVersion,
          status: activate ? "active" : "draft",
          isActive: activate,
          steps: mapSteps(payload.steps),
          sourceComputationIds: payload.sourceComputationIds ?? [],
          conversationId: payload.conversationId ?? null,
          createdBy: userId,
        },
      ],
      { session },
    );

    return created.toJSON();
  });

  return plan;
};

export const activateActionPlan = async ({
  organizationId,
  businessId,
  planId,
}) =>
  runInTransaction(async (session) => {
    const target = await ActionPlan.forTenant(organizationId)
      .findOne({ _id: planId, businessId })
      .session(session);
    if (!target) {
      throw fail("Action plan not found", 404);
    }
    if (target.status === "completed") {
      throw fail("Completed action plans cannot be reactivated", 400);
    }

    await ActionPlan.forTenant(organizationId).updateMany(
      { businessId, isActive: true, _id: { $ne: target._id } },
      { $set: { status: "superseded", isActive: false } },
      { session },
    );

    target.status = "active";
    target.isActive = true;
    await target.save({ session });
    return target.toJSON();
  });

export const updatePlanStep = async ({
  organizationId,
  businessId,
  planId,
  stepId,
  status,
}) => {
  const plan = await ActionPlan.forTenant(organizationId).findOne({
    _id: planId,
    businessId,
  });
  if (!plan) {
    throw fail("Action plan not found", 404);
  }

  const step = plan.steps.find((s) => s.stepId === stepId);
  if (!step) {
    throw fail("Plan step not found", 404);
  }

  const now = new Date();
  step.status = status;
  if (status === "in_progress" && !step.startedAt) step.startedAt = now;
  if (status === "done") {
    if (!step.startedAt) step.startedAt = now;
    step.completedAt = now;
  }

  const allTerminal = plan.steps.every(
    (s) => s.status === "done" || s.status === "skipped",
  );
  if (allTerminal && plan.status === "active") {
    plan.status = "completed";
    plan.isActive = false;
  }

  await plan.save();
  return plan.toJSON();
};

export const listActionPlans = async (
  organizationId,
  businessId,
  query = {},
) => {
  const { page, limit, skip } = getPagination(query, 20, 100);
  const filter = { businessId };
  if (query.status) filter.status = query.status;

  const [plans, total] = await Promise.all([
    ActionPlan.forTenant(organizationId)
      .find(filter)
      .sort({ version: -1 })
      .skip(skip)
      .limit(limit),
    ActionPlan.forTenant(organizationId).countDocuments(filter),
  ]);

  return {
    plans: plans.map((p) => p.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const getActionPlan = async (organizationId, businessId, planId) => {
  const plan = await ActionPlan.forTenant(organizationId).findOne({
    _id: planId,
    businessId,
  });
  if (!plan) {
    throw fail("Action plan not found", 404);
  }
  return plan.toJSON();
};
