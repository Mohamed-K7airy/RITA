import mongoose from "mongoose";
import { fail } from "../utils/fail.js";

/**
 * Verifies that all referenced document IDs belong to the caller's tenant
 * (and optionally the active business) without leaking cross-tenant existence (404).
 */
export const assertSameTenant = async (
  Model,
  ids,
  { organizationId, businessId = null, label = "Resource", session = null },
) => {
  const list = Array.isArray(ids) ? ids : [ids];
  const uniqueIds = [...new Set(list.filter(Boolean).map(String))];
  if (uniqueIds.length === 0) return;

  for (const id of uniqueIds) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw fail(`Invalid ${label} id`, 400);
    }
  }

  const filter = { _id: { $in: uniqueIds } };
  if (businessId) {
    filter.businessId = businessId;
  }

  const query = Model.forTenant(organizationId).countDocuments(filter);
  if (session) query.session(session);

  const count = await query;
  if (count !== uniqueIds.length) {
    throw fail(`${label} not found`, 404);
  }
};

export default assertSameTenant;
