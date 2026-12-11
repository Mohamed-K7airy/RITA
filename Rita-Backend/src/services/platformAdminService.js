import Organization from "../models/modelOrganization.js";
import User from "../models/modelUser.js";
import Message from "../models/modelMessage.js";
import { createNotification } from "./notificationService.js";
import { disconnectUserOrgSockets } from "../sockets/index.js";
import Membership from "../models/modelMembership.js";
import { generateRandomToken } from "../utils/hash.js";
import { fail } from "../utils/fail.js";

/**
 * Platform Admin Overview (Architecture §6 / Q2):
 * Returns ONLY system-level aggregated metrics — NEVER any organization content.
 */
export const getPlatformOverview = async () => {
  const [totalUsers, activeOrgs, suspendedOrgs, totalAiMessages] =
    await Promise.all([
      User.countDocuments({}),
      Organization.countDocuments({ status: "active" }),
      Organization.countDocuments({ status: "suspended" }),
      Message.unscoped("platform_admin_aggregated_usage").countDocuments({
        role: "assistant",
      }),
    ]);

  return {
    users: { total: totalUsers },
    organizations: { active: activeOrgs, suspended: suspendedOrgs },
    aiUsage: { totalAssistantMessages: totalAiMessages },
  };
};

export const setOrganizationStatus = async ({ organizationId, status }) => {
  const org = await Organization.findById(organizationId);
  if (!org) throw fail("Organization not found", 404);

  const previousStatus = org.status;
  org.status = status;
  await org.save();

  if (status === "suspended") {
    const members = await Membership.forTenant(organizationId).find({});
    await Promise.all(
      members.map((m) => disconnectUserOrgSockets(m.userId, organizationId)),
    );
  }

  return {
    organization: org.toJSON(),
    previousStatus,
    newStatus: status,
  };
};

/**
 * Break-Glass exceptional support access (Approved Q2 / Architecture §6):
 * - Mandatory reason
 * - Strictly bounded duration (<= 60 minutes)
 * - Mandatory Audit Log (written by controller with actorType:'admin')
 * - Immediate notification to Organization Owner
 */
export const grantBreakGlassAccess = async ({
  adminUserId,
  organizationId,
  reason,
  durationMinutes,
}) => {
  if (durationMinutes < 1 || durationMinutes > 60) {
    throw fail("Break-glass duration must be between 1 and 60 minutes", 400);
  }

  const org = await Organization.findById(organizationId);
  if (!org || org.status === "deleted") {
    throw fail("Organization not found", 404);
  }

  const grantedAt = new Date();
  const expiresAt = new Date(grantedAt.getTime() + durationMinutes * 60 * 1000);
  const grantId = `bg_${generateRandomToken(8)}`;

  // Notify organization owner immediately (Architecture §6 / Q2)
  await createNotification({
    userId: org.ownerId,
    organizationId: org._id,
    scope: "org",
    type: "break_glass",
    titleKey: "notifications.break_glass.title",
    bodyKey: "notifications.break_glass.body",
    params: {
      grantId,
      adminUserId: String(adminUserId),
      reason,
      expiresAt: expiresAt.toISOString(),
    },
    link: { kind: "Organization", id: String(org._id) },
  });

  return {
    grantId,
    organizationId: String(org._id),
    adminUserId: String(adminUserId),
    reason,
    grantedAt,
    expiresAt,
    durationMinutes,
  };
};
