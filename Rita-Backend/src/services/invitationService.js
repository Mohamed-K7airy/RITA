import env from "../config/env.js";
import Invitation from "../models/modelInvitation.js";
import Membership from "../models/modelMembership.js";
import Organization from "../models/modelOrganization.js";
import Session from "../models/modelSession.js";
import User from "../models/modelUser.js";
import { INVITABLE_ROLES, canManageRole, getPermissions } from "../utils/userRoles.js";
import { generateRandomToken, sha256 } from "../utils/hash.js";
import { getPagination, pageMeta } from "../utils/queryHelpers.js";
import { runInTransaction } from "../utils/withTransaction.js";
import { fail } from "../utils/fail.js";
import emailService from "./emailService.js";

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const createInvitation = async ({
  organizationId,
  actorRole,
  invitedBy,
  email,
  role,
}) => {
  if (!INVITABLE_ROLES.includes(role)) {
    throw fail("Invalid invitation role", 400);
  }

  if (!canManageRole(actorRole, role)) {
    throw fail("You cannot invite a user with an equal or higher role", 403);
  }

  const normalizedEmail = email.trim().toLowerCase();

  const [organization, activeMembersCount, pendingInvitesCount, existingUser] =
    await Promise.all([
      Organization.findById(organizationId),
      Membership.forTenant(organizationId).countDocuments({ status: "active" }),
      Invitation.forTenant(organizationId).countDocuments({ isPending: true }),
      User.findOne({ email: normalizedEmail }),
    ]);

  if (!organization || organization.status !== "active") {
    throw fail("Organization not found", 404);
  }

  if (existingUser) {
    const alreadyMember = await Membership.forTenant(organizationId).exists({
      userId: existingUser._id,
    });
    if (alreadyMember) {
      throw fail("User is already a member of this organization", 409);
    }
  }

  const maxMembers = organization.planLimits?.maxMembers ?? 5;
  if (activeMembersCount + pendingInvitesCount >= maxMembers) {
    throw fail("Organization member limit reached", 409);
  }

  const existingPending = await Invitation.forTenant(organizationId).exists({
    email: normalizedEmail,
    isPending: true,
  });
  if (existingPending) {
    throw fail("A pending invitation already exists for this email", 409);
  }

  const rawToken = generateRandomToken(32);
  const tokenHash = sha256(rawToken);
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS);

  const invitation = await Invitation.forTenant(organizationId).create({
    email: normalizedEmail,
    role,
    tokenHash,
    invitedBy,
    status: "pending",
    isPending: true,
    expiresAt,
  });

  const inviteUrl = `${env.APP_BASE_URL}/invitations/accept?token=${rawToken}`;

  await emailService.sendInvitationEmail({
    to: normalizedEmail,
    organizationName: organization.name,
    role,
    inviteUrl,
  });

  // Return inviteToken & inviteUrl so owner/admin can share manually while email is deferred (Q7)
  return {
    invitation: invitation.toJSON(),
    inviteToken: rawToken,
    inviteUrl,
  };
};

export const listInvitations = async (organizationId, query = {}) => {
  const { page, limit, skip } = getPagination(query, 20, 100);
  const filter = {};
  if (query.status) filter.status = query.status;

  const [invitations, total] = await Promise.all([
    Invitation.forTenant(organizationId)
      .find(filter)
      .populate("invitedBy", "fullName email")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Invitation.forTenant(organizationId).countDocuments(filter),
  ]);

  return {
    invitations: invitations.map((inv) => inv.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const revokeInvitation = async ({ organizationId, invitationId }) => {
  const invitation =
    await Invitation.forTenant(organizationId).findById(invitationId);
  if (!invitation) {
    throw fail("Invitation not found", 404);
  }

  if (invitation.status !== "pending") {
    throw fail("Only pending invitations can be revoked", 400);
  }

  invitation.status = "revoked";
  invitation.isPending = false;
  await invitation.save();

  return invitation.toJSON();
};

export const acceptInvitation = async ({
  rawToken,
  userId,
  userEmail,
  sessionId,
}) => {
  const tokenHash = sha256(rawToken);

  // R-01: pre-tenant lookup derives organizationId strictly from the invitation record
  const invitation = await Invitation.unscoped("invitation_accept_by_token")
    .findOne({ tokenHash })
    .select("+tokenHash");

  if (!invitation || invitation.status !== "pending") {
    throw fail("Invitation is invalid or no longer pending", 404);
  }

  if (invitation.expiresAt <= new Date()) {
    invitation.status = "expired";
    invitation.isPending = false;
    await invitation.save();
    throw fail("Invitation has expired", 410);
  }

  if (invitation.email !== userEmail.trim().toLowerCase()) {
    throw fail("This invitation was issued for a different email address", 403);
  }

  const organizationId = invitation.organizationId;

  const result = await runInTransaction(async (session) => {
    const org = await Organization.findById(organizationId).session(session);
    if (!org || org.status !== "active") {
      throw fail("Organization is no longer active", 404);
    }

    const existingMembership = await Membership.forTenant(organizationId)
      .findOne({ userId })
      .session(session);
    if (existingMembership) {
      throw fail("You are already a member of this organization", 409);
    }

    const activeCount = await Membership.forTenant(organizationId)
      .countDocuments({ status: "active" })
      .session(session);
    if (activeCount >= (org.planLimits?.maxMembers ?? 5)) {
      throw fail("Organization member limit reached", 409);
    }

    const [membership] = await Membership.create(
      [
        {
          organizationId,
          userId,
          role: invitation.role,
          status: "active",
          invitedBy: invitation.invitedBy,
        },
      ],
      { session },
    );

    const updatedInvite = await Invitation.forTenant(organizationId)
      .findOneAndUpdate(
        { _id: invitation._id, status: "pending", isPending: true },
        {
          $set: {
            status: "accepted",
            isPending: false,
            acceptedBy: userId,
            acceptedAt: new Date(),
          },
        },
        { new: true, session },
      );

    if (!updatedInvite) {
      throw fail("Invitation was already consumed", 409);
    }

    if (sessionId) {
      await Session.updateOne(
        { _id: sessionId, userId, revokedAt: null },
        { $set: { activeOrganizationId: organizationId } },
        { session },
      );
    }

    return {
      organization: org.toJSON(),
      membership: membership.toJSON(),
      invitation: updatedInvite.toJSON(),
      permissions: getPermissions(membership.role),
    };
  });

  return result;
};
