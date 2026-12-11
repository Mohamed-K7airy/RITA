import Membership from "../models/modelMembership.js";
import Session from "../models/modelSession.js";
import { ORG_ROLES, canManageRole } from "../utils/userRoles.js";
import { getPagination, pageMeta } from "../utils/queryHelpers.js";
import { fail } from "../utils/fail.js";
import { disconnectUserOrgSockets } from "../sockets/index.js";

export const listMembers = async (organizationId, query = {}) => {
  const { page, limit, skip } = getPagination(query, 20, 100);
  const filter = {};
  if (query.role) filter.role = query.role;
  if (query.status) filter.status = query.status;

  const [members, total] = await Promise.all([
    Membership.forTenant(organizationId)
      .find(filter)
      .populate("userId", "fullName email preferredLocale status avatar")
      .sort({ joinedAt: 1 })
      .skip(skip)
      .limit(limit),
    Membership.forTenant(organizationId).countDocuments(filter),
  ]);

  return {
    members: members.map((m) => m.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const changeMemberRole = async ({
  organizationId,
  actorRole,
  actorUserId,
  memberId,
  newRole,
}) => {
  if (newRole === ORG_ROLES.OWNER) {
    throw fail(
      "Cannot assign owner role directly; use transferOwnership instead",
      400,
    );
  }

  const membership =
    await Membership.forTenant(organizationId).findById(memberId);
  if (!membership) {
    throw fail("Member not found", 404);
  }

  if (String(membership.userId) === String(actorUserId)) {
    throw fail("You cannot change your own role", 403);
  }

  if (!canManageRole(actorRole, membership.role)) {
    throw fail("You cannot manage a member with an equal or higher role", 403);
  }

  if (!canManageRole(actorRole, newRole)) {
    throw fail("You cannot assign a role equal to or higher than your own", 403);
  }

  const previousRole = membership.role;
  membership.role = newRole;
  await membership.save();

  await disconnectUserOrgSockets(membership.userId, organizationId);

  return {
    membership: membership.toJSON(),
    before: { role: previousRole },
    after: { role: membership.role },
  };
};

export const updateMemberStatus = async ({
  organizationId,
  actorRole,
  actorUserId,
  memberId,
  status,
}) => {
  const membership =
    await Membership.forTenant(organizationId).findById(memberId);
  if (!membership) {
    throw fail("Member not found", 404);
  }

  if (String(membership.userId) === String(actorUserId)) {
    throw fail("You cannot change your own membership status", 403);
  }

  if (!canManageRole(actorRole, membership.role)) {
    throw fail("You cannot manage a member with an equal or higher role", 403);
  }

  const previousStatus = membership.status;
  membership.status = status;
  await membership.save();

  if (status === "suspended") {
    await disconnectUserOrgSockets(membership.userId, organizationId);
  }

  return {
    membership: membership.toJSON(),
    before: { status: previousStatus },
    after: { status: membership.status },
  };
};

export const removeMember = async ({
  organizationId,
  actorRole,
  actorUserId,
  memberId,
}) => {
  const membership =
    await Membership.forTenant(organizationId).findById(memberId);
  if (!membership) {
    throw fail("Member not found", 404);
  }

  if (String(membership.userId) === String(actorUserId)) {
    throw fail("You cannot remove yourself from the organization", 403);
  }

  if (!canManageRole(actorRole, membership.role)) {
    throw fail("You cannot remove a member with an equal or higher role", 403);
  }

  await Membership.forTenant(organizationId).deleteOne({ _id: membership._id });

  // Clear activeOrganizationId on any active session targeting the removed org
  await Session.updateMany(
    { userId: membership.userId, activeOrganizationId: organizationId },
    { $set: { activeOrganizationId: null } },
  );

  await disconnectUserOrgSockets(membership.userId, organizationId);

  return {
    removedMemberId: String(membership._id),
    removedUserId: String(membership.userId),
    previousRole: membership.role,
  };
};
