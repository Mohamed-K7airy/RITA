import Organization from "../models/modelOrganization.js";
import Business from "../models/modelBusiness.js";
import { getPagination, pageMeta } from "../utils/queryHelpers.js";
import { fail } from "../utils/fail.js";
import { syncBusinessToSupabase } from "./integrations/profileSyncClient.js";

export const createBusiness = async (organizationId, payload) => {
  const [organization, activeCount] = await Promise.all([
    Organization.findById(organizationId),
    Business.forTenant(organizationId).countDocuments({ isDeleted: false }),
  ]);

  if (!organization || organization.status !== "active") {
    throw fail("Organization not found", 404);
  }

  const maxBusinesses = organization.planLimits?.maxBusinesses ?? 1;
  if (activeCount >= maxBusinesses) {
    throw fail(
      `Business limit reached (max ${maxBusinesses} for current plan)`,
      409,
    );
  }

  const business = await Business.forTenant(organizationId).create({
    name: payload.name,
    niche: payload.niche,
    country: payload.country || organization.countryCode || undefined,
    baseCurrency: payload.baseCurrency || organization.defaultCurrency,
    locale: payload.locale || organization.defaultLocale,
    stage: payload.stage ?? null,
    bottleneck: payload.bottleneck ?? null,
    channelsUsed: payload.channelsUsed ?? [],
  });

  const createdJson = business.toJSON();
  syncBusinessToSupabase(createdJson);
  return createdJson;
};

export const listBusinesses = async (organizationId, query = {}) => {
  const { page, limit, skip } = getPagination(query, 20, 100);
  const filter = { isDeleted: false };
  if (query.niche) filter.niche = query.niche;
  if (query.stage) filter.stage = query.stage;

  const [businesses, total] = await Promise.all([
    Business.forTenant(organizationId)
      .find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Business.forTenant(organizationId).countDocuments(filter),
  ]);

  return {
    businesses: businesses.map((b) => b.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const getBusiness = async (organizationId, businessId) => {
  const business = await Business.forTenant(organizationId).findOne({
    _id: businessId,
    isDeleted: false,
  });
  if (!business) {
    throw fail("Business not found", 404);
  }
  return business.toJSON();
};

export const updateBusiness = async (organizationId, businessId, updates) => {
  const business = await Business.forTenant(organizationId).findOne({
    _id: businessId,
    isDeleted: false,
  });
  if (!business) {
    throw fail("Business not found", 404);
  }

  const before = {
    name: business.name,
    niche: business.niche,
    stage: business.stage,
    bottleneck: business.bottleneck,
    baseCurrency: business.baseCurrency,
    locale: business.locale,
  };

  Object.assign(business, updates);
  await business.save();

  const updatedJson = business.toJSON();
  syncBusinessToSupabase(updatedJson);

  return {
    business: updatedJson,
    before,
    after: {
      name: business.name,
      niche: business.niche,
      stage: business.stage,
      bottleneck: business.bottleneck,
      baseCurrency: business.baseCurrency,
      locale: business.locale,
    },
  };
};

export const softDeleteBusiness = async (organizationId, businessId) => {
  const business = await Business.forTenant(organizationId).findOne({
    _id: businessId,
    isDeleted: false,
  });
  if (!business) {
    throw fail("Business not found", 404);
  }

  business.isDeleted = true;
  business.deletedAt = new Date();
  await business.save();

  return {
    deletedBusinessId: String(business._id),
    deletedAt: business.deletedAt,
  };
};
