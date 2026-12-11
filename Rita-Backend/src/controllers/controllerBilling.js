import asyncWrapper from "../middleware/asyncWrapper.js";
import * as paymentService from "../services/payments/paymentService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { assertId } from "../utils/queryHelpers.js";
import { send } from "../utils/respond.js";

const getSummary = asyncWrapper(async (req, res) => {
  const data = await paymentService.getBillingSummary(
    req.tenant.organizationId,
  );
  send(res, data);
});

const checkout = asyncWrapper(async (req, res) => {
  const data = await paymentService.createCheckout({
    organizationId: req.tenant.organizationId,
    planCode: req.body.planCode,
    provider: req.body.provider,
    currency: req.body.currency,
    billingUser: req.currentUser,
    billingData: req.body.billingData,
    redirectionUrl: req.body.redirectionUrl,
  });

  await logActivity({
    req,
    action: ACTIONS.BILLING_CHECKOUT,
    resource: { kind: "Organization", id: req.tenant.organizationId },
    changes: { after: { planCode: req.body.planCode, provider: data.provider } },
  });

  send(res, data, 201);
});

const cancelSubscription = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "subscription id");
  const sub = await paymentService.cancelSubscription({
    organizationId: req.tenant.organizationId,
    subscriptionId: req.params.id,
  });

  await logActivity({
    req,
    action: ACTIONS.BILLING_SUBSCRIPTION_CANCEL,
    resource: { kind: "Subscription", id: sub._id },
  });

  send(res, sub);
});

const refundPayment = asyncWrapper(async (req, res) => {
  assertId(req.params.id, "payment id");
  const result = await paymentService.refundPayment({
    organizationId: req.tenant.organizationId,
    paymentId: req.params.id,
  });

  await logActivity({
    req,
    action: ACTIONS.BILLING_PAYMENT_REFUNDED,
    resource: { kind: "Payment", id: result.payment._id },
    changes: {
      after: {
        provider: result.payment.provider,
        amount: result.payment.amount,
        status: result.payment.status,
      },
    },
  });

  send(res, result);
});

// Raw-body webhook handler (mounted BEFORE express.json() in src/app.js)
const handleWebhook = asyncWrapper(async (req, res) => {
  const result = await paymentService.handlePaymentWebhook({
    provider: req.params.provider,
    rawBody: req.body,
    headers: req.headers,
    query: req.query,
  });

  if (!result.duplicate && result.payment?.organizationId) {
    await logActivity({
      req,
      organizationId: result.payment.organizationId,
      actorType: "system",
      action:
        result.payment.status === "refunded"
          ? ACTIONS.BILLING_PAYMENT_REFUNDED
          : ACTIONS.BILLING_PAYMENT_RECORDED,
      resource: { kind: "Payment", id: result.payment._id },
      changes: {
        after: {
          provider: result.payment.provider,
          amount: result.payment.amount,
          status: result.payment.status,
        },
      },
    });
  }

  send(res, result, result.duplicate ? 200 : 201);
});

export default {
  getSummary,
  checkout,
  cancelSubscription,
  refundPayment,
  handleWebhook,
};
