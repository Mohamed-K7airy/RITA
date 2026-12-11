import Organization from "../../models/modelOrganization.js";
import Subscription from "../../models/modelSubscription.js";
import Payment from "../../models/modelPayment.js";
import {
  getDefaultPaymentProvider,
  getPaymentAdapter,
  listPaymentProviders,
} from "./adapters/index.js";
import { toDecimal128 } from "../../utils/money.js";
import { runInTransaction } from "../../utils/withTransaction.js";
import { fail } from "../../utils/fail.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const PLAN_CATALOG = Object.freeze({
  founding_package: {
    planCode: "founding_package",
    amount: "299.00",
    currency: "EGP",
    interval: "one_time",
    durationDays: 90,
    entitlements: {
      maxBusinesses: 1,
      maxMembers: 5,
      reportsPerMonth: 30,
      aiMessagesPerMonth: 500,
    },
  },
  weekly_followup: {
    planCode: "weekly_followup",
    amount: "79.00",
    currency: "EGP",
    interval: "monthly",
    durationDays: 30,
    entitlements: {
      maxBusinesses: 2,
      maxMembers: 10,
      reportsPerMonth: 60,
      aiMessagesPerMonth: 1500,
    },
  },
});

export const getPlanDefinition = (planCode) => {
  const plan = PLAN_CATALOG[planCode];
  if (!plan) throw fail(`Unknown planCode '${planCode}'`, 400);
  return plan;
};

export const createCheckout = async ({
  organizationId,
  planCode,
  provider = getDefaultPaymentProvider(),
  currency = undefined,
  billingUser = null,
  billingData = null,
  redirectionUrl = undefined,
}) => {
  const org = await Organization.findById(organizationId);
  if (!org || org.status !== "active") {
    throw fail("Organization not found", 404);
  }
  const plan = getPlanDefinition(planCode);
  const adapter = getPaymentAdapter(provider);
  return adapter.createCheckout(org, plan, {
    currency,
    billingUser,
    billingData,
    redirectionUrl,
  });
};

export const getBillingSummary = async (organizationId) => {
  const [subscriptions, payments] = await Promise.all([
    Subscription.forTenant(organizationId).find({}).sort({ createdAt: -1 }),
    Payment.forTenant(organizationId)
      .find({})
      .sort({ paidAt: -1, createdAt: -1 })
      .limit(50),
  ]);

  return {
    defaultProvider: getDefaultPaymentProvider(),
    providers: listPaymentProviders(),
    plans: Object.values(PLAN_CATALOG),
    subscriptions: subscriptions.map((s) => s.toJSON()),
    payments: payments.map((p) => p.toJSON()),
  };
};

const applyConfirmedPayment = async ({
  organizationId,
  planCode,
  provider,
  providerPaymentId,
  providerEventId,
  amount,
  currency,
  status = "paid",
  metadata = {},
}) => {
  // Idempotency check across webhook retries (Database design §3.26)
  const existingByEvent = await Payment.unscoped(
    "payment_webhook_idempotency",
  ).findOne({ provider, providerEventId });
  if (existingByEvent) {
    return {
      payment: existingByEvent.toJSON(),
      subscription: null,
      duplicate: true,
    };
  }

  // Handle refund webhook updating an already recorded payment
  if (status === "refunded") {
    const existingPayment = await Payment.unscoped(
      "payment_webhook_refund_lookup",
    ).findOne({ provider, providerPaymentId });
    if (existingPayment) {
      if (existingPayment.status === "refunded") {
        return {
          payment: existingPayment.toJSON(),
          subscription: null,
          duplicate: true,
        };
      }
      existingPayment.status = "refunded";
      await existingPayment.save();
      return {
        payment: existingPayment.toJSON(),
        subscription: null,
        duplicate: false,
      };
    }
  }

  const org = await Organization.findById(organizationId);
  if (!org || org.status === "deleted") {
    throw fail("Organization not found for payment", 404);
  }
  const plan = getPlanDefinition(planCode);

  const result = await runInTransaction(async (session) => {
    const now = new Date();
    const periodEnd = new Date(now.getTime() + plan.durationDays * MS_PER_DAY);

    let sub = await Subscription.forTenant(organizationId)
      .findOne({ planCode, isLive: true })
      .session(session);

    if (status === "paid") {
      if (sub) {
        sub.status = "active";
        sub.isLive = true;
        sub.currentPeriodStart = now;
        sub.currentPeriodEnd = periodEnd;
        sub.provider = provider;
        sub.providerSubscriptionId = providerPaymentId;
        sub.entitlements = plan.entitlements;
        await sub.save({ session });
      } else {
        const [createdSub] = await Subscription.create(
          [
            {
              organizationId,
              planCode,
              status: "active",
              isLive: true,
              amount: toDecimal128(amount || plan.amount),
              currency: currency || plan.currency,
              interval: plan.interval,
              currentPeriodStart: now,
              currentPeriodEnd: periodEnd,
              provider,
              providerSubscriptionId: providerPaymentId,
              entitlements: plan.entitlements,
            },
          ],
          { session },
        );
        sub = createdSub;
      }

      await Organization.updateOne(
        { _id: organizationId },
        { $set: { planLimits: plan.entitlements } },
        { session },
      );
    }

    const [payment] = await Payment.create(
      [
        {
          organizationId,
          subscriptionId: sub ? sub._id : null,
          amount: toDecimal128(amount || plan.amount),
          currency: currency || plan.currency,
          status,
          provider,
          providerPaymentId,
          providerEventId,
          paidAt: status === "paid" ? now : null,
          metadata,
        },
      ],
      { session },
    );

    return {
      payment: payment.toJSON(),
      subscription: sub ? sub.toJSON() : null,
      duplicate: false,
    };
  });

  return result;
};

export const handlePaymentWebhook = async ({
  provider,
  rawBody,
  headers,
  query = {},
}) => {
  const adapter = getPaymentAdapter(provider);
  const valid = adapter.verifyWebhook(rawBody, headers, query);
  if (!valid) {
    throw fail("Invalid payment webhook signature", 401);
  }

  const event = adapter.parseEvent(rawBody);
  const organizationId = event.metadata?.organizationId;
  const planCode = event.metadata?.planCode;

  if (event.status !== "refunded" && (!organizationId || !planCode)) {
    throw fail("Webhook metadata missing organizationId or planCode", 400);
  }

  return applyConfirmedPayment({
    organizationId,
    planCode,
    provider: adapter.name,
    providerPaymentId: event.providerPaymentId,
    providerEventId: event.providerEventId,
    amount: event.amount,
    currency: event.currency,
    status: event.status,
    metadata: event.metadata,
  });
};

export const recordManualPayment = async ({
  organizationId,
  planCode,
  amount,
  currency,
  reference,
  recordedBy,
}) =>
  applyConfirmedPayment({
    organizationId,
    planCode,
    provider: "manual",
    providerPaymentId: reference,
    providerEventId: `manual:${reference}`,
    amount,
    currency,
    status: "paid",
    metadata: { recordedBy: String(recordedBy) },
  });

export const cancelSubscription = async ({ organizationId, subscriptionId }) => {
  const sub = await Subscription.forTenant(organizationId).findById(
    subscriptionId,
  );
  if (!sub) {
    throw fail("Subscription not found", 404);
  }

  const adapter = getPaymentAdapter(sub.provider);
  await adapter.cancel(sub);

  sub.status = "cancelled";
  sub.isLive = false;
  sub.cancelAtPeriodEnd = true;
  await sub.save();

  return sub.toJSON();
};

export const refundPayment = async ({ organizationId, paymentId }) => {
  const payment = await Payment.forTenant(organizationId).findById(paymentId);
  if (!payment) {
    throw fail("Payment not found", 404);
  }
  if (payment.status !== "paid") {
    throw fail("Only paid payments can be refunded", 400);
  }

  const adapter = getPaymentAdapter(payment.provider);
  const refundResult = await adapter.refund(payment.toJSON());

  payment.status = "refunded";
  await payment.save();

  return {
    payment: payment.toJSON(),
    refund: refundResult,
  };
};
