import CostItem from "../models/modelCostItem.js";
import MarketingChannel from "../models/modelMarketingChannel.js";
import { assertSameTenant } from "./tenantGuard.js";
import { toDecimal128 } from "../utils/money.js";
import { getPagination, pageMeta } from "../utils/queryHelpers.js";
import { fail } from "../utils/fail.js";

export const createCostItem = async (organizationId, businessId, payload) => {
  if (payload.channelId) {
    // R-02: ensure channel belongs to same organization AND same business
    await assertSameTenant(MarketingChannel, payload.channelId, {
      organizationId,
      businessId,
      label: "MarketingChannel",
    });
  }

  const costItem = await CostItem.forTenant(organizationId).create({
    businessId,
    name: payload.name,
    category: payload.category,
    amount: toDecimal128(payload.amount),
    currency: payload.currency,
    period: payload.period,
    channelId: payload.channelId ?? null,
    provenanceType: payload.provenanceType ?? "user_data",
    effectiveFrom: new Date(payload.effectiveFrom),
    effectiveTo: payload.effectiveTo ? new Date(payload.effectiveTo) : null,
  });

  return costItem.toJSON();
};

export const listCostItems = async (organizationId, businessId, query = {}) => {
  const { page, limit, skip } = getPagination(query, 20, 100);
  const filter = { businessId };
  if (query.category) filter.category = query.category;
  if (query.period) filter.period = query.period;
  if (query.channelId) filter.channelId = query.channelId;

  const [costItems, total] = await Promise.all([
    CostItem.forTenant(organizationId)
      .find(filter)
      .sort({ effectiveFrom: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit),
    CostItem.forTenant(organizationId).countDocuments(filter),
  ]);

  return {
    costItems: costItems.map((c) => c.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const getCostItem = async (organizationId, businessId, costItemId) => {
  const item = await CostItem.forTenant(organizationId).findOne({
    _id: costItemId,
    businessId,
  });
  if (!item) {
    throw fail("Cost item not found", 404);
  }
  return item.toJSON();
};

export const updateCostItem = async (
  organizationId,
  businessId,
  costItemId,
  updates,
) => {
  const item = await CostItem.forTenant(organizationId).findOne({
    _id: costItemId,
    businessId,
  });
  if (!item) {
    throw fail("Cost item not found", 404);
  }

  if (updates.channelId !== undefined && updates.channelId !== null) {
    await assertSameTenant(MarketingChannel, updates.channelId, {
      organizationId,
      businessId,
      label: "MarketingChannel",
    });
  }

  if (updates.name !== undefined) item.name = updates.name;
  if (updates.category !== undefined) item.category = updates.category;
  if (updates.amount !== undefined) item.amount = toDecimal128(updates.amount);
  if (updates.currency !== undefined) item.currency = updates.currency;
  if (updates.period !== undefined) item.period = updates.period;
  if (updates.channelId !== undefined) item.channelId = updates.channelId;
  if (updates.provenanceType !== undefined) {
    item.provenanceType = updates.provenanceType;
  }
  if (updates.effectiveFrom !== undefined) {
    item.effectiveFrom = new Date(updates.effectiveFrom);
  }
  if (updates.effectiveTo !== undefined) {
    item.effectiveTo = updates.effectiveTo
      ? new Date(updates.effectiveTo)
      : null;
  }

  await item.save();
  return item.toJSON();
};

export const deleteCostItem = async (organizationId, businessId, costItemId) => {
  const res = await CostItem.forTenant(organizationId).deleteOne({
    _id: costItemId,
    businessId,
  });
  if (res.deletedCount === 0) {
    throw fail("Cost item not found", 404);
  }
  return { deletedCostItemId: String(costItemId) };
};
