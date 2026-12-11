import crypto from "crypto";
import env from "../../../config/env.js";
import { generateRandomToken } from "../../../utils/hash.js";
import { assertValidPaymentAdapter } from "./adapterBase.js";

/**
 * First Generic Payment Adapter for Beta MVP (Architecture §7):
 * Supports manual billing recording by platform_admin plus HMAC-signed webhook verification.
 */
const adapterManual = assertValidPaymentAdapter({
  name: "manual",

  async createCheckout(organization, plan) {
    const reference = `MAN-${Date.now()}-${generateRandomToken(4).toUpperCase()}`;
    return {
      provider: "manual",
      reference,
      url: null,
      amount: plan.amount,
      currency: plan.currency,
      organizationId: String(organization._id),
      planCode: plan.planCode,
    };
  },

  verifyWebhook(rawBody, headers = {}) {
    const secret = env.PAYMENT_WEBHOOK_SECRET;
    const signature = headers["x-payment-signature"];
    if (!secret || !signature || !rawBody) return false;

    const rawText = Buffer.isBuffer(rawBody)
      ? rawBody.toString("utf8")
      : String(rawBody);
    const expected = crypto
      .createHmac("sha256", secret)
      .update(rawText)
      .digest("hex");

    const sigBuf = Buffer.from(String(signature), "hex");
    const expBuf = Buffer.from(expected, "hex");
    if (sigBuf.length !== expBuf.length || sigBuf.length === 0) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
  },

  parseEvent(rawBody) {
    const rawText = Buffer.isBuffer(rawBody)
      ? rawBody.toString("utf8")
      : String(rawBody);
    const parsed = JSON.parse(rawText);

    return {
      type: parsed.type || "payment.succeeded",
      providerEventId: String(parsed.eventId),
      providerPaymentId: String(parsed.paymentId),
      amount: String(parsed.amount),
      currency: String(parsed.currency || "USD"),
      status: parsed.status || "paid",
      metadata: parsed.metadata || {},
    };
  },

  async cancel(subscription) {
    return {
      cancelled: true,
      providerSubscriptionId: subscription.providerSubscriptionId || null,
    };
  },

  async refund(payment) {
    return {
      refunded: true,
      providerPaymentId: payment.providerPaymentId,
    };
  },
});

export default adapterManual;
