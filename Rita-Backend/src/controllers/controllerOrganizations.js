import asyncWrapper from "../middleware/asyncWrapper.js";
import * as organizationService from "../services/organizationService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { send } from "../utils/respond.js";

// ─── Current Organization Handlers ───

const getCurrent = asyncWrapper(async (req, res) => {
  const organization = await organizationService.getOrganization(
    req.tenant.organizationId,
  );
  send(res, organization);
});

const updateCurrent = asyncWrapper(async (req, res) => {
  const { organization, before, after } =
    await organizationService.updateOrganization(
      req.tenant.organizationId,
      req.body,
    );

  await logActivity({
    req,
    action: ACTIONS.ORG_UPDATE,
    resource: { kind: "Organization", id: organization._id },
    changes: { before, after },
  });

  send(res, organization);
});

const transferOwnership = asyncWrapper(async (req, res) => {
  const result = await organizationService.transferOwnership({
    organizationId: req.tenant.organizationId,
    currentOwnerId: req.currentUser.id,
    targetUserId: req.body.targetUserId,
  });

  await logActivity({
    req,
    action: ACTIONS.ORG_OWNERSHIP_TRANSFER,
    resource: { kind: "Organization", id: req.tenant.organizationId },
    changes: {
      before: { ownerId: result.previousOwnerId },
      after: { ownerId: result.newOwnerId },
    },
  });

  send(res, result);
});

export default {
  getCurrent,
  updateCurrent,
  transferOwnership,
};
