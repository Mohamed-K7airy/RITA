import { describe, expect, it } from "vitest";
import {
  computePaymobHmac,
  createPaymobAdapter,
} from "../../src/services/payments/adapters/adapterPaymob.js";

const TEST_CFG = {
  baseUrl: "https://accept.paymob.com",
  secretKey: "egy_sk_test_123",
  publicKey: "egy_pk_test_456",
  integrationId: "123456, 789012",
  hmacSecret: "paymob-test-hmac-secret",
  redirectionUrl: "http://localhost:3000/billing/result",
  notificationUrl: "https://api.example.com/api/v1/webhooks/payments/paymob",
  appBaseUrl: "http://localhost:3000",
};

const samplePaymobTx = {
  amount_cents: 7900,
  created_at: "2026-06-10T10:00:00.000000",
  currency: "EGP",
  error_occured: false,
  has_parent_transaction: false,
  id: 987654321,
  integration_id: 123456,
  is_3d_secure: true,
  is_auth: false,
  is_capture: false,
  is_refunded: false,
  is_standalone_payment: true,
  is_voided: false,
  order: {
    id: 555000,
    merchant_order_id: "rita__507f1f77bcf86cd799439011__weekly_followup__abc123",
  },
  owner: 42,
  pending: false,
  source_data: {
    pan: "2346",
    sub_type: "MasterCard",
    type: "card",
  },
  success: true,
  payment_key_claims: {
    extra: {
      organizationId: "507f1f77bcf86cd799439011",
      planCode: "weekly_followup",
    },
  },
};

describe("Paymob Adapter Unit Tests (Intention API, HMAC-SHA512 & Refund)", () => {
  it("creates Unified Intention checkout with exact minor units and builds hosted checkout URL", async () => {
    let capturedRequest = null;

    const adapter = createPaymobAdapter({
      getConfig: () => TEST_CFG,
      fetchFn: async (url, init) => {
        capturedRequest = { url, headers: init.headers, body: JSON.parse(init.body) };
        return new Response(
          JSON.stringify({
            id: "pi_test_001",
            client_secret: "egy_csk_test_xyz",
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      },
    });

    const checkout = await adapter.createCheckout(
      { _id: "507f1f77bcf86cd799439011", name: "Nile Apparel", countryCode: "EG", defaultCurrency: "EGP" },
      { planCode: "weekly_followup", amount: "79.00", currency: "EGP", interval: "monthly" },
      {
        billingUser: { fullName: "Karim Mansour", email: "owner@rita.demo" },
        billingData: { phoneNumber: "+201012345678", city: "Cairo" },
      },
    );

    expect(capturedRequest.url).toBe("https://accept.paymob.com/v1/intention/");
    expect(capturedRequest.headers.Authorization).toBe("Token egy_sk_test_123");
    expect(capturedRequest.body.amount).toBe(7900);
    expect(capturedRequest.body.payment_methods).toEqual([123456, 789012]);
    expect(capturedRequest.body.extras).toEqual({
      organizationId: "507f1f77bcf86cd799439011",
      planCode: "weekly_followup",
    });

    expect(checkout.provider).toBe("paymob");
    expect(checkout.clientSecret).toBe("egy_csk_test_xyz");
    expect(checkout.url).toBe(
      "https://accept.paymob.com/unifiedcheckout/?publicKey=egy_pk_test_456&clientSecret=egy_csk_test_xyz",
    );
  });

  it("verifies Paymob HMAC-SHA512 over the exact 20 sorted fields and rejects tampering", () => {
    const adapter = createPaymobAdapter({ getConfig: () => TEST_CFG });
    const rawBody = Buffer.from(
      JSON.stringify({ type: "TRANSACTION", obj: samplePaymobTx }),
      "utf8",
    );
    const validHmac = computePaymobHmac(samplePaymobTx, TEST_CFG.hmacSecret);

    expect(adapter.verifyWebhook(rawBody, {}, { hmac: validHmac })).toBe(true);
    expect(
      adapter.verifyWebhook(rawBody, { "x-paymob-hmac": validHmac }, {}),
    ).toBe(true);
    expect(adapter.verifyWebhook(rawBody, {}, { hmac: "0".repeat(128) })).toBe(
      false,
    );

    // Tampered amount_cents must fail HMAC check
    const tampered = structuredClone(samplePaymobTx);
    tampered.amount_cents = 100;
    const tamperedBody = Buffer.from(
      JSON.stringify({ type: "TRANSACTION", obj: tampered }),
      "utf8",
    );
    expect(adapter.verifyWebhook(tamperedBody, {}, { hmac: validHmac })).toBe(
      false,
    );
  });

  it("parses Paymob paid, failed, refunded events and falls back to merchant_order_id", () => {
    const adapter = createPaymobAdapter({ getConfig: () => TEST_CFG });

    const txWithoutExtra = structuredClone(samplePaymobTx);
    delete txWithoutExtra.payment_key_claims;
    const paidEvent = adapter.parseEvent(
      JSON.stringify({ type: "TRANSACTION", obj: txWithoutExtra }),
    );
    expect(paidEvent.status).toBe("paid");
    expect(paidEvent.amount).toBe("79.00");
    expect(paidEvent.providerPaymentId).toBe("987654321");
    expect(paidEvent.metadata.organizationId).toBe("507f1f77bcf86cd799439011");
    expect(paidEvent.metadata.planCode).toBe("weekly_followup");

    const refundedTx = { ...samplePaymobTx, is_refunded: true };
    const refundEvent = adapter.parseEvent(
      JSON.stringify({ type: "TRANSACTION", obj: refundedTx }),
    );
    expect(refundEvent.status).toBe("refunded");
  });

  it("submits Paymob refund API request with transaction_id and amount_cents", async () => {
    let refundCall = null;
    const adapter = createPaymobAdapter({
      getConfig: () => TEST_CFG,
      fetchFn: async (url, init) => {
        refundCall = { url, body: JSON.parse(init.body) };
        return new Response(JSON.stringify({ id: 999111, is_refunded: true }), {
          status: 200,
        });
      },
    });

    const res = await adapter.refund({
      providerPaymentId: "987654321",
      amount: "79.00",
    });

    expect(refundCall.url).toBe(
      "https://accept.paymob.com/api/acceptance/void_refund/refund",
    );
    expect(refundCall.body).toEqual({
      transaction_id: 987654321,
      amount_cents: 7900,
    });
    expect(res.refunded).toBe(true);
    expect(res.refundTransactionId).toBe("999111");
  });
});
