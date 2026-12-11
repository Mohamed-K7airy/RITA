import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../../src/app.js";
import Organization from "../../src/models/modelOrganization.js";
import Payment from "../../src/models/modelPayment.js";
import { computePaymobHmac } from "../../src/services/payments/adapters/adapterPaymob.js";
import {
  clearDatabase,
  startTestDb,
  stopTestDb,
} from "../setup/mongoSetup.js";
import { csrfHeaders, registerAgent } from "../setup/httpHelper.js";

const buildPaymobTx = ({
  txId = 7001001,
  organizationId,
  planCode = "weekly_followup",
  amountCents = 7900,
  success = true,
  isRefunded = false,
}) => ({
  amount_cents: amountCents,
  created_at: "2026-06-11T12:00:00.000000",
  currency: "EGP",
  error_occured: false,
  has_parent_transaction: false,
  id: txId,
  integration_id: 123456,
  is_3d_secure: true,
  is_auth: false,
  is_capture: false,
  is_refunded: isRefunded,
  is_standalone_payment: true,
  is_voided: false,
  order: {
    id: txId + 50,
    merchant_order_id: `rita__${organizationId}__${planCode}__nonce01`,
  },
  owner: 10,
  pending: false,
  source_data: { pan: "1111", sub_type: "Visa", type: "card" },
  success,
  payment_key_claims: {
    extra: { organizationId, planCode },
  },
});

describe("Paymob Billing & Webhook Integration Tests", () => {
  beforeAll(async () => {
    await startTestDb();
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  it("verifies Paymob HMAC-SHA512 webhook, activates subscription atomically, deduplicates retries, handles refund webhook, and enforces tenant isolation", async () => {
    const orgA = await registerAgent({ email: "paymob-a@rita.test" });
    const orgB = await registerAgent({ email: "paymob-b@rita.test" });

    // Billing summary exposes paymob as default provider
    const summary = await request(app)
      .get("/api/v1/billing")
      .set("Cookie", orgA.cookies);
    expect(summary.status).toBe(200);
    expect(summary.body.data.providers).toContain("paymob");
    expect(summary.body.data.defaultProvider).toBe("paymob");

    const txObj = buildPaymobTx({
      txId: 88001122,
      organizationId: orgA.organization._id,
      planCode: "weekly_followup",
      amountCents: 7900,
    });
    const rawBody = JSON.stringify({ type: "TRANSACTION", obj: txObj });
    const validHmac = computePaymobHmac(txObj, process.env.PAYMOB_HMAC_SECRET);

    // 1) Invalid HMAC -> 401
    const badSig = await request(app)
      .post(`/api/v1/webhooks/payments/paymob?hmac=${"a".repeat(128)}`)
      .set("Content-Type", "application/json")
      .send(rawBody);
    expect(badSig.status).toBe(401);

    // 2) Valid Paymob HMAC-SHA512 webhook -> 201 + Subscription + Org planLimits upgraded
    const okWh = await request(app)
      .post(`/api/v1/webhooks/payments/paymob?hmac=${validHmac}`)
      .set("Content-Type", "application/json")
      .send(rawBody);
    expect(okWh.status).toBe(201);
    expect(okWh.body.data.duplicate).toBe(false);
    expect(okWh.body.data.payment.provider).toBe("paymob");
    expect(okWh.body.data.payment.amount).toBe("79.00");
    expect(okWh.body.data.subscription.planCode).toBe("weekly_followup");

    const orgAfter = await Organization.findById(orgA.organization._id);
    expect(orgAfter.planLimits.maxBusinesses).toBe(2);
    expect(orgAfter.planLimits.aiMessagesPerMonth).toBe(1500);

    // 3) Replaying identical Paymob webhook -> 200 duplicate (idempotent)
    const replay = await request(app)
      .post(`/api/v1/webhooks/payments/paymob?hmac=${validHmac}`)
      .set("Content-Type", "application/json")
      .send(rawBody);
    expect(replay.status).toBe(200);
    expect(replay.body.data.duplicate).toBe(true);

    // 4) Cross-tenant refund attempt by Org B on Org A's payment -> 404
    const paymentId = okWh.body.data.payment._id;
    const crossRefund = await request(app)
      .post(`/api/v1/billing/payments/${paymentId}/refund`)
      .set(csrfHeaders)
      .set("Cookie", orgB.cookies)
      .send({});
    expect(crossRefund.status).toBe(404);

    // 5) Paymob refund webhook callback updates existing payment status to 'refunded'
    const refundTx = buildPaymobTx({
      txId: 88001122,
      organizationId: orgA.organization._id,
      planCode: "weekly_followup",
      amountCents: 7900,
      isRefunded: true,
    });
    const refundBody = JSON.stringify({ type: "TRANSACTION", obj: refundTx });
    const refundHmac = computePaymobHmac(
      refundTx,
      process.env.PAYMOB_HMAC_SECRET,
    );

    const refundWh = await request(app)
      .post(`/api/v1/webhooks/payments/paymob?hmac=${refundHmac}`)
      .set("Content-Type", "application/json")
      .send(refundBody);
    expect(refundWh.status).toBe(201);
    expect(refundWh.body.data.payment.status).toBe("refunded");

    const updatedPayment = await Payment.forTenant(
      orgA.organization._id,
    ).findById(paymentId);
    expect(updatedPayment.status).toBe("refunded");
  });
});
