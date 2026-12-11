import asyncWrapper from "../middleware/asyncWrapper.js";
import * as platformAdminService from "../services/platformAdminService.js";
import * as paymentService from "../services/payments/paymentService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { assertId } from "../utils/queryHelpers.js";
import { send } from "../utils/respond.js";

const getOverview = asyncWrapper(async (_req, res) => {
  const data = await platformAdminService.getPlatformOverview();
  send(res, data);
});

const updateOrgStatus = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "organization id");
  const result = await platformAdminService.setOrganizationStatus({
    organizationId: req.params.id,
    status: req.body.status,
  });

  await logActivity({
    req,
    organizationId: req.params.id,
    actorId: req.currentUser.id,
    actorType: "admin",
    action: ACTIONS.ADMIN_ORG_STATUS,
    resource: { kind: "Organization", id: req.params.id },
    changes: {
      before: { status: result.previousStatus },
      after: { status: result.newStatus },
    },
    reason: req.body.reason,
  });

  send(res, result);
});

const grantBreakGlass = asyncWrapper(async (req, res) => {
  const grant = await platformAdminService.grantBreakGlassAccess({
    adminUserId: req.currentUser.id,
    organizationId: req.body.organizationId,
    reason: req.body.reason,
    durationMinutes: req.body.durationMinutes,
  });

  await logActivity({
    req,
    organizationId: req.body.organizationId,
    actorId: req.currentUser.id,
    actorType: "admin",
    action: ACTIONS.ADMIN_BREAK_GLASS,
    resource: { kind: "Organization", id: req.body.organizationId },
    changes: {
      after: {
        grantId: grant.grantId,
        durationMinutes: grant.durationMinutes,
        expiresAt: grant.expiresAt,
      },
    },
    reason: req.body.reason,
  });

  send(res, grant, 201);
});

const recordManualPayment = asyncWrapper(async (req, res) => {
  const result = await paymentService.recordManualPayment({
    organizationId: req.body.organizationId,
    planCode: req.body.planCode,
    amount: req.body.amount,
    currency: req.body.currency,
    reference: req.body.reference,
    recordedBy: req.currentUser.id,
  });

  await logActivity({
    req,
    organizationId: req.body.organizationId,
    actorId: req.currentUser.id,
    actorType: "admin",
    action: ACTIONS.BILLING_PAYMENT_RECORDED,
    resource: { kind: "Payment", id: result.payment._id },
    changes: {
      after: {
        planCode: req.body.planCode,
        amount: result.payment.amount,
        provider: "manual",
      },
    },
    reason: req.body.reason,
  });

  send(res, result, result.duplicate ? 200 : 201);
});

export default {
  getOverview,
  updateOrgStatus,
  grantBreakGlass,
  recordManualPayment,
};
