import MarketingChannel from "../models/modelMarketingChannel.js";
import { toDecimal128 } from "../utils/money.js";
import { getPagination, pageMeta } from "../utils/queryHelpers.js";
import { fail } from "../utils/fail.js";

const mapResponseCurve = (curve) => {
  if (curve === undefined) return undefined;
  if (curve === null) return null;
  return {
    model: curve.model || "piecewise_linear_concave",
    fittedFrom: curve.fittedFrom || "estimated",
    version: curve.version || 1,
    segments: curve.segments.map((s) => ({
      upTo: toDecimal128(s.upTo),
      marginalReturn: toDecimal128(s.marginalReturn),
    })),
  };
};

export const createChannel = async (organizationId, businessId, payload) => {
  const exists = await MarketingChannel.forTenant(organizationId).exists({
    businessId,
    key: payload.key,
  });
  if (exists) {
    throw fail(
      "A marketing channel with this key already exists in this business",
      409,
    );
  }

  const channel = await MarketingChannel.forTenant(organizationId).create({
    businessId,
    key: payload.key,
    label: payload.label,
    type: payload.type,
    currentSpend: toDecimal128(payload.currentSpend),
    minSpend:
      payload.minSpend !== undefined && payload.minSpend !== null
        ? toDecimal128(payload.minSpend)
        : null,
    maxSpend:
      payload.maxSpend !== undefined && payload.maxSpend !== null
        ? toDecimal128(payload.maxSpend)
        : null,
    responseCurve: mapResponseCurve(payload.responseCurve) ?? null,
    isActive: payload.isActive ?? true,
  });

  return channel.toJSON();
};

export const listChannels = async (organizationId, businessId, query = {}) => {
  const { page, limit, skip } = getPagination(query, 20, 100);
  const filter = { businessId };
  if (query.active === "true") filter.isActive = true;
  if (query.active === "false") filter.isActive = false;
  if (query.type) filter.type = query.type;

  const [channels, total] = await Promise.all([
    MarketingChannel.forTenant(organizationId)
      .find(filter)
      .sort({ key: 1 })
      .skip(skip)
      .limit(limit),
    MarketingChannel.forTenant(organizationId).countDocuments(filter),
  ]);

  return {
    channels: channels.map((c) => c.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const getChannel = async (organizationId, businessId, channelId) => {
  const channel = await MarketingChannel.forTenant(organizationId).findOne({
    _id: channelId,
    businessId,
  });
  if (!channel) {
    throw fail("Marketing channel not found", 404);
  }
  return channel.toJSON();
};

export const updateChannel = async (
  organizationId,
  businessId,
  channelId,
  updates,
) => {
  const channel = await MarketingChannel.forTenant(organizationId).findOne({
    _id: channelId,
    businessId,
  });
  if (!channel) {
    throw fail("Marketing channel not found", 404);
  }

  if (updates.label !== undefined) channel.label = updates.label;
  if (updates.type !== undefined) channel.type = updates.type;
  if (updates.currentSpend !== undefined) {
    channel.currentSpend = toDecimal128(updates.currentSpend);
  }
  if (updates.minSpend !== undefined) {
    channel.minSpend =
      updates.minSpend === null ? null : toDecimal128(updates.minSpend);
  }
  if (updates.maxSpend !== undefined) {
    channel.maxSpend =
      updates.maxSpend === null ? null : toDecimal128(updates.maxSpend);
  }
  if (updates.responseCurve !== undefined) {
    channel.responseCurve = mapResponseCurve(updates.responseCurve);
  }
  if (updates.isActive !== undefined) channel.isActive = updates.isActive;

  await channel.save();
  return channel.toJSON();
};

export const deleteChannel = async (organizationId, businessId, channelId) => {
  const res = await MarketingChannel.forTenant(organizationId).deleteOne({
    _id: channelId,
    businessId,
  });
  if (res.deletedCount === 0) {
    throw fail("Marketing channel not found", 404);
  }
  return { deletedChannelId: String(channelId) };
};
