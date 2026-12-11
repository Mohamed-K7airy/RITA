import CheckIn from "../models/modelCheckIn.js";
import ActionPlan from "../models/modelActionPlan.js";
import { assertSameTenant } from "./tenantGuard.js";
import { upsertFacts } from "./factService.js";
import { getWeekStart } from "../utils/timezone.js";
import { toDecimal128 } from "../utils/money.js";
import { getPagination, pageMeta } from "../utils/queryHelpers.js";
import { fail } from "../utils/fail.js";

export const createCheckIn = async ({
  organization,
  business,
  userId,
  payload,
}) => {
  const organizationId = organization._id;
  const businessId = business._id;

  // R-02: verify planId belongs to same organization & business
  await assertSameTenant(ActionPlan, payload.planId, {
    organizationId,
    businessId,
    label: "ActionPlan",
  });

  // Q9 / R-16: compute weekStart using organization's timezone and weekStartsOn
  const referenceDate = payload.forDate ? new Date(payload.forDate) : new Date();
  const weekStart = getWeekStart(
    referenceDate,
    organization.timezone,
    organization.weekStartsOn,
  );

  const duplicate = await CheckIn.forTenant(organizationId).exists({
    businessId,
    weekStart,
  });
  if (duplicate) {
    throw fail("A check-in already exists for this business week", 409);
  }

  const checkIn = await CheckIn.forTenant(organizationId).create({
    businessId,
    planId: payload.planId,
    weekStart,
    reportedMetrics: payload.reportedMetrics.map((m) => ({
      factKey: m.factKey,
      actual: toDecimal128(m.actual),
      expected:
        m.expected !== undefined && m.expected !== null
          ? toDecimal128(m.expected)
          : null,
    })),
    stepUpdates: payload.stepUpdates ?? [],
    notes: payload.notes ?? "",
    submittedBy: userId,
  });

  // Apply step updates to the referenced action plan
  if (payload.stepUpdates?.length) {
    const plan = await ActionPlan.forTenant(organizationId).findOne({
      _id: payload.planId,
      businessId,
    });
    if (plan) {
      const now = new Date();
      for (const upd of payload.stepUpdates) {
        const step = plan.steps.find((s) => s.stepId === upd.stepId);
        if (step) {
          step.status = upd.status;
          if (upd.status === "in_progress" && !step.startedAt) {
            step.startedAt = now;
          }
          if (upd.status === "done") step.completedAt = now;
        }
      }
      await plan.save();
    }
  }

  // Persist reported actuals as fresh user_data facts
  const factItems = payload.reportedMetrics.map((m) => ({
    key: m.factKey,
    valueNumber: m.actual,
    unit: m.unit || "count",
    currency: m.unit === "currency" ? m.currency || business.baseCurrency : null,
    provenanceType: "user_data",
    sourceRef: `weekly_checkin:${weekStart.toISOString().slice(0, 10)}`,
    confidence: 0.95,
  }));

  await upsertFacts({
    organizationId,
    businessId,
    facts: factItems,
    createdBy: userId,
  });

  return checkIn.toJSON();
};

export const listCheckIns = async (organizationId, businessId, query = {}) => {
  const { page, limit, skip } = getPagination(query, 20, 100);
  const filter = { businessId };
  if (query.planId) filter.planId = query.planId;

  const [checkIns, total] = await Promise.all([
    CheckIn.forTenant(organizationId)
      .find(filter)
      .sort({ weekStart: -1 })
      .skip(skip)
      .limit(limit),
    CheckIn.forTenant(organizationId).countDocuments(filter),
  ]);

  return {
    checkIns: checkIns.map((c) => c.toJSON()),
    ...pageMeta(page, limit, total),
  };
};
