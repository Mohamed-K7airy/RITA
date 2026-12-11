import DecisionLog from "../models/modelDecisionLog.js";
import Computation from "../models/modelComputation.js";
import Message from "../models/modelMessage.js";
import { assertSameTenant } from "./tenantGuard.js";
import { getPagination, pageMeta } from "../utils/queryHelpers.js";
import { fail } from "../utils/fail.js";

export const createDecision = async ({
  organizationId,
  businessId,
  userId,
  payload,
}) => {
  if (payload.linkedComputationId) {
    await assertSameTenant(Computation, payload.linkedComputationId, {
      organizationId,
      businessId,
      label: "Computation",
    });
  }
  if (payload.linkedMessageId) {
    await assertSameTenant(Message, payload.linkedMessageId, {
      organizationId,
      label: "Message",
    });
  }

  const doc = await DecisionLog.forTenant(organizationId).create({
    businessId,
    title: payload.title,
    decision: payload.decision,
    rationale: payload.rationale ?? "",
    linkedComputationId: payload.linkedComputationId ?? null,
    linkedMessageId: payload.linkedMessageId ?? null,
    tags: payload.tags ?? [],
    madeBy: userId,
    decidedAt: payload.decidedAt ? new Date(payload.decidedAt) : new Date(),
  });

  return doc.toJSON();
};

export const listDecisions = async (organizationId, businessId, query = {}) => {
  const { page, limit, skip } = getPagination(query, 20, 100);
  const filter = { businessId };
  if (query.tag) filter.tags = String(query.tag).trim();

  const [decisions, total] = await Promise.all([
    DecisionLog.forTenant(organizationId)
      .find(filter)
      .sort({ decidedAt: -1 })
      .skip(skip)
      .limit(limit),
    DecisionLog.forTenant(organizationId).countDocuments(filter),
  ]);

  return {
    decisions: decisions.map((d) => d.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const deleteDecision = async (organizationId, businessId, decisionId) => {
  const res = await DecisionLog.forTenant(organizationId).deleteOne({
    _id: decisionId,
    businessId,
  });
  if (res.deletedCount === 0) {
    throw fail("Decision log not found", 404);
  }
  return { deletedDecisionId: String(decisionId) };
};
