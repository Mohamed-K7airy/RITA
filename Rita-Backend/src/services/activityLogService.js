import ActivityLog from "../models/modelActivityLog.js";
import {
  assertId,
  escapeRegex,
  getPagination,
  pageMeta,
  parseDateRange,
} from "../utils/queryHelpers.js";
import { fail } from "../utils/fail.js";

export const listActivityLogs = async (organizationId, query = {}) => {
  const { page, limit, skip } = getPagination(query, 30, 100);
  const filter = {};

  if (query.actorId) {
    assertId(query.actorId, "actorId");
    filter.actorId = query.actorId;
  }
  if (query.action) {
    filter.action = new RegExp(`^${escapeRegex(query.action)}`);
  }
  if (query.resourceKind) {
    filter["resource.kind"] = query.resourceKind;
  }
  if (query.resourceId) {
    filter["resource.id"] = String(query.resourceId);
  }
  if (query.outcome) {
    filter.outcome = query.outcome;
  }
  if (query.from || query.to) {
    const { from, to } = parseDateRange(query);
    filter.createdAt = { $gte: from, $lte: to };
  }

  const [logs, total] = await Promise.all([
    ActivityLog.forTenant(organizationId)
      .find(filter)
      .populate("actorId", "fullName email")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    ActivityLog.forTenant(organizationId).countDocuments(filter),
  ]);

  return {
    logs: logs.map((l) => l.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const getActivityLog = async (organizationId, id) => {
  assertId(id, "activityLog id");
  const log = await ActivityLog.forTenant(organizationId)
    .findById(id)
    .populate("actorId", "fullName email");
  if (!log) {
    throw fail("Activity log not found", 404);
  }
  return log.toJSON();
};
