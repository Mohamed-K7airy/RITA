import asyncWrapper from "../middleware/asyncWrapper.js";
import * as invitationService from "../services/invitationService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { send } from "../utils/respond.js";

// ─── Invitation Handlers ───

const createInvitation = asyncWrapper(async (req, res) => {
  const result = await invitationService.createInvitation({
    organizationId: req.tenant.organizationId,
    actorRole: req.tenant.role,
    invitedBy: req.currentUser.id,
    email: req.body.email,
    role: req.body.role,
  });

  await logActivity({
    req,
    action: ACTIONS.INVITATION_CREATE,
    resource: { kind: "Invitation", id: result.invitation._id },
    changes: {
      after: { email: result.invitation.email, role: result.invitation.role },
    },
  });

  send(res, result, 201);
});

const listInvitations = asyncWrapper(async (req, res) => {
  const data = await invitationService.listInvitations(
    req.tenant.organizationId,
    req.query,
  );
  send(res, data);
});

const revokeInvitation = asyncWrapper(async (req, res) => {
  const invitation = await invitationService.revokeInvitation({
    organizationId: req.tenant.organizationId,
    invitationId: req.params.id,
  });

  await logActivity({
    req,
    action: ACTIONS.INVITATION_REVOKE,
    resource: { kind: "Invitation", id: invitation._id },
    changes: { before: { status: "pending" }, after: { status: "revoked" } },
  });

  send(res, invitation);
});

const acceptInvitation = asyncWrapper(async (req, res) => {
  const result = await invitationService.acceptInvitation({
    rawToken: req.body.token,
    userId: req.currentUser.id,
    userEmail: req.currentUser.email,
    sessionId: req.session.id,
  });

  await logActivity({
    req,
    organizationId: result.organization._id,
    actorId: req.currentUser.id,
    action: ACTIONS.INVITATION_ACCEPT,
    resource: { kind: "Invitation", id: result.invitation._id },
    changes: {
      after: {
        role: result.membership.role,
        membershipId: result.membership._id,
      },
    },
  });

  send(res, result);
});

export default {
  createInvitation,
  listInvitations,
  revokeInvitation,
  acceptInvitation,
};
