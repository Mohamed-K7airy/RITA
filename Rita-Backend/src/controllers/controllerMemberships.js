import asyncWrapper from "../middleware/asyncWrapper.js";
import * as membershipService from "../services/membershipService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { send } from "../utils/respond.js";

// ─── Organization Members Handlers ───

const listMembers = asyncWrapper(async (req, res) => {
  const data = await membershipService.listMembers(
    req.tenant.organizationId,
    req.query,
  );
  send(res, data);
});

const changeRole = asyncWrapper(async (req, res) => {
  const { membership, before, after } =
    await membershipService.changeMemberRole({
      organizationId: req.tenant.organizationId,
      actorRole: req.tenant.role,
      actorUserId: req.currentUser.id,
      memberId: req.params.id,
      newRole: req.body.role,
    });

  await logActivity({
    req,
    action: ACTIONS.MEMBER_ROLE_CHANGE,
    resource: { kind: "Membership", id: membership._id },
    changes: { before, after },
  });

  send(res, membership);
});

const updateStatus = asyncWrapper(async (req, res) => {
  const { membership, before, after } =
    await membershipService.updateMemberStatus({
      organizationId: req.tenant.organizationId,
      actorRole: req.tenant.role,
      actorUserId: req.currentUser.id,
      memberId: req.params.id,
      status: req.body.status,
    });

  await logActivity({
    req,
    action: ACTIONS.MEMBER_STATUS_CHANGE,
    resource: { kind: "Membership", id: membership._id },
    changes: { before, after },
  });

  send(res, membership);
});

const removeMember = asyncWrapper(async (req, res) => {
  const result = await membershipService.removeMember({
    organizationId: req.tenant.organizationId,
    actorRole: req.tenant.role,
    actorUserId: req.currentUser.id,
    memberId: req.params.id,
  });

  await logActivity({
    req,
    action: ACTIONS.MEMBER_REMOVE,
    resource: { kind: "Membership", id: result.removedMemberId },
    changes: {
      before: { userId: result.removedUserId, role: result.previousRole },
      after: null,
    },
  });

  send(res, result);
});

export default {
  listMembers,
  changeRole,
  updateStatus,
  removeMember,
};
