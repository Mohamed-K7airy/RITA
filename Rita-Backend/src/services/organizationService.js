import Organization from "../models/modelOrganization.js";
import Membership from "../models/modelMembership.js";
import { ORG_ROLES } from "../utils/userRoles.js";
import { runInTransaction } from "../utils/withTransaction.js";
import { fail } from "../utils/fail.js";
import { disconnectUserOrgSockets } from "../sockets/index.js";

export const getOrganization = async (organizationId) => {
  const org = await Organization.findById(organizationId);
  if (!org || org.status === "deleted") {
    throw fail("Organization not found", 404);
  }
  return org.toJSON();
};

export const updateOrganization = async (organizationId, updates) => {
  const org = await Organization.findById(organizationId);
  if (!org || org.status !== "active") {
    throw fail("Organization not found", 404);
  }

  const before = {
    name: org.name,
    countryCode: org.countryCode,
    defaultCurrency: org.defaultCurrency,
    defaultLocale: org.defaultLocale,
    timezone: org.timezone,
    weekStartsOn: org.weekStartsOn,
  };

  Object.assign(org, updates);
  await org.save();

  return {
    organization: org.toJSON(),
    before,
    after: {
      name: org.name,
      countryCode: org.countryCode,
      defaultCurrency: org.defaultCurrency,
      defaultLocale: org.defaultLocale,
      timezone: org.timezone,
      weekStartsOn: org.weekStartsOn,
    },
  };
};

export const transferOwnership = async ({
  organizationId,
  currentOwnerId,
  targetUserId,
}) => {
  if (String(currentOwnerId) === String(targetUserId)) {
    throw fail("Target user is already the organization owner", 400);
  }

  const result = await runInTransaction(async (session) => {
    const org = await Organization.findById(organizationId).session(session);
    if (!org || org.status !== "active") {
      throw fail("Organization not found", 404);
    }
    if (String(org.ownerId) !== String(currentOwnerId)) {
      throw fail("Only the current organization owner can transfer ownership", 403);
    }

    const [currentOwnerMembership, targetMembership] = await Promise.all([
      Membership.forTenant(organizationId)
        .findOne({ userId: currentOwnerId, role: ORG_ROLES.OWNER })
        .session(session),
      Membership.forTenant(organizationId)
        .findOne({ userId: targetUserId, status: "active" })
        .session(session),
    ]);

    if (!currentOwnerMembership) {
      throw fail("Current owner membership not found", 404);
    }
    if (!targetMembership) {
      throw fail("Target member not found in this organization", 404);
    }

    // Demote current owner first so unique_single_owner_per_org index is preserved
    currentOwnerMembership.role = ORG_ROLES.ADMIN;
    await currentOwnerMembership.save({ session });

    targetMembership.role = ORG_ROLES.OWNER;
    await targetMembership.save({ session });

    org.ownerId = targetMembership.userId;
    await org.save({ session });

    return {
      organization: org.toJSON(),
      previousOwnerId: String(currentOwnerId),
      newOwnerId: String(targetMembership.userId),
    };
  });

  await Promise.all([
    disconnectUserOrgSockets(currentOwnerId, organizationId),
    disconnectUserOrgSockets(targetUserId, organizationId),
  ]);

  return result;
};
