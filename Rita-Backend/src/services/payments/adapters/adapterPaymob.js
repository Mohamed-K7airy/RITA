import crypto from "crypto";
import Decimal from "decimal.js";
import env from "../../../config/env.js";
import { generateRandomToken } from "../../../utils/hash.js";
import { fail } from "../../../utils/fail.js";
import { assertValidPaymentAdapter } from "./adapterBase.js";

/**
 * Exact 20-field lexicographical order required by Paymob's HMAC-SHA512
 * Transaction Processed Callback specification.
 */
const PAYMOB_HMAC_FIELDS = Object.freeze([
  "amount_cents",
  "created_at",
  "currency",
  "error_occured",
  "has_parent_transaction",
  "id",
  "integration_id",
  "is_3d_secure",
  "is_auth",
  "is_capture",
  "is_refunded",
  "is_standalone_payment",
  "is_voided",
  "order.id",
  "owner",
  "pending",
  "source_data.pan",
  "source_data.sub_type",
  "source_data.type",
  "success",
]);

const getNestedValue = (obj, dottedPath) => {
  const parts = dottedPath.split(".");
  let curr = obj;
  for (const part of parts) {
    if (curr === null || curr === undefined) return "";
    curr = curr[part];
  }
  if (curr === null || curr === undefined) return "";
  if (typeof curr === "boolean") return curr ? "true" : "false";
  return String(curr);
};

export const buildPaymobHmacString = (txObj) =>
  PAYMOB_HMAC_FIELDS.map((field) => getNestedValue(txObj, field)).join("");

export const computePaymobHmac = (txObj, hmacSecret) =>
  crypto
    .createHmac("sha512", hmacSecret)
    .update(buildPaymobHmacString(txObj))
    .digest("hex");

const parseIntegrationIds = (raw) =>
  String(raw || "")
    .split(",")
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter((n) => Number.isInteger(n) && n > 0);

const toMinorUnits = (decimalStr) =>
  Number(new Decimal(String(decimalStr)).mul(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toString());

const fromMinorUnits = (cents) =>
  new Decimal(String(cents ?? 0)).div(100).toFixed(2);

const splitFullName = (fullName = "Rita Customer") => {
  const parts = String(fullName || "Rita Customer").trim().split(/\s+/);
  const firstName = parts[0] || "Rita";
  const lastName = parts.slice(1).join(" ") || "Customer";
  return { firstName, lastName };
};

const parseMerchantOrderRef = (ref) => {
  if (typeof ref !== "string") return {};
  // Format: rita__<organizationId>__<planCode>__<nonce>
  const parts = ref.split("__");
  if (parts.length >= 4 && parts[0] === "rita") {
    return {
      organizationId: parts[1],
      planCode: parts[2],
    };
  }
  return {};
};

export const createPaymobAdapter = ({
  getConfig = () => ({
    baseUrl: env.PAYMOB_BASE_URL,
    secretKey: env.PAYMOB_SECRET_KEY,
    publicKey: env.PAYMOB_PUBLIC_KEY,
    integrationId: env.PAYMOB_INTEGRATION_ID,
    hmacSecret: env.PAYMOB_HMAC_SECRET,
    redirectionUrl: env.PAYMOB_REDIRECTION_URL,
    notificationUrl: env.PAYMOB_NOTIFICATION_URL,
    appBaseUrl: env.APP_BASE_URL,
  }),
  fetchFn = globalThis.fetch,
} = {}) =>
  assertValidPaymentAdapter({
    name: "paymob",

    async createCheckout(organization, plan, options = {}) {
      const cfg = getConfig();
      const paymentMethods = parseIntegrationIds(cfg.integrationId);

      if (!cfg.secretKey || !cfg.publicKey || paymentMethods.length === 0) {
        throw fail(
          "Paymob is not fully configured (PAYMOB_SECRET_KEY, PAYMOB_PUBLIC_KEY, PAYMOB_INTEGRATION_ID are required)",
          503,
        );
      }

      const amountCents = toMinorUnits(plan.amount);
      const currency = options.currency || plan.currency || organization.defaultCurrency || "EGP";
      const { firstName, lastName } = splitFullName(
        options.billingUser?.fullName || organization.name,
      );
      const specialReference = `rita__${organization._id}__${plan.planCode}__${generateRandomToken(6)}`;

      const intentionPayload = {
        amount: amountCents,
        currency,
        payment_methods: paymentMethods,
        items: [
          {
            name: plan.planCode,
            amount: amountCents,
            description: `Rita ${plan.planCode} (${plan.interval})`,
            quantity: 1,
          },
        ],
        billing_data: {
          first_name: options.billingData?.firstName || firstName,
          last_name: options.billingData?.lastName || lastName,
          email: options.billingData?.email || options.billingUser?.email || "billing@rita.app",
          phone_number: options.billingData?.phoneNumber || options.billingUser?.phone || "+201000000000",
          country: options.billingData?.country || organization.countryCode || "EG",
          city: options.billingData?.city || "Cairo",
          street: options.billingData?.street || "NA",
          building: options.billingData?.building || "NA",
          floor: options.billingData?.floor || "NA",
          apartment: options.billingData?.apartment || "NA",
        },
        extras: {
          organizationId: String(organization._id),
          planCode: plan.planCode,
        },
        special_reference: specialReference,
        redirection_url:
          options.redirectionUrl ||
          cfg.redirectionUrl ||
          `${cfg.appBaseUrl}/billing/callback`,
      };

      if (cfg.notificationUrl) {
        intentionPayload.notification_url = cfg.notificationUrl;
      }

      const base = cfg.baseUrl.replace(/\/+$/, "");
      const res = await fetchFn(`${base}/v1/intention/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Token ${cfg.secretKey}`,
        },
        body: JSON.stringify(intentionPayload),
        signal: AbortSignal.timeout(15000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw fail(
          `Paymob intention creation failed (HTTP ${res.status})${errText ? `: ${errText.slice(0, 200)}` : ""}`,
          502,
        );
      }

      const data = await res.json();
      if (!data?.client_secret) {
        throw fail("Paymob response missing client_secret", 502);
      }

      const checkoutUrl = `${base}/unifiedcheckout/?publicKey=${encodeURIComponent(cfg.publicKey)}&clientSecret=${encodeURIComponent(data.client_secret)}`;

      return {
        provider: "paymob",
        reference: specialReference,
        intentionId: data.id ? String(data.id) : null,
        clientSecret: data.client_secret,
        url: checkoutUrl,
        amount: plan.amount,
        currency,
        organizationId: String(organization._id),
        planCode: plan.planCode,
      };
    },

    verifyWebhook(rawBody, headers = {}, query = {}) {
      const cfg = getConfig();
      const secret = cfg.hmacSecret;
      const incomingHmac =
        query?.hmac ||
        headers["x-paymob-hmac"] ||
        headers["hmac"];

      if (!secret || !incomingHmac || !rawBody) return false;

      let parsed;
      try {
        const rawText = Buffer.isBuffer(rawBody)
          ? rawBody.toString("utf8")
          : String(rawBody);
        parsed = JSON.parse(rawText);
      } catch {
        return false;
      }

      const txObj = parsed?.obj || parsed;
      if (!txObj || typeof txObj !== "object" || txObj.id === undefined) {
        return false;
      }

      const expected = computePaymobHmac(txObj, secret);
      const sigBuf = Buffer.from(String(incomingHmac).toLowerCase(), "hex");
      const expBuf = Buffer.from(expected.toLowerCase(), "hex");
      if (sigBuf.length !== expBuf.length || sigBuf.length === 0) return false;
      return crypto.timingSafeEqual(sigBuf, expBuf);
    },

    parseEvent(rawBody) {
      const rawText = Buffer.isBuffer(rawBody)
        ? rawBody.toString("utf8")
        : String(rawBody);
      const parsed = JSON.parse(rawText);
      const txObj = parsed?.obj || parsed;

      let status = "failed";
      if (txObj.is_refunded === true || txObj.is_voided === true) {
        status = "refunded";
      } else if (txObj.pending === true) {
        status = "pending";
      } else if (txObj.success === true) {
        status = "paid";
      }

      const extra =
        txObj.payment_key_claims?.extra ||
        parsed?.intention?.extras ||
        txObj.order?.data ||
        {};
      const refMeta = parseMerchantOrderRef(txObj.order?.merchant_order_id);

      const organizationId = extra.organizationId || refMeta.organizationId;
      const planCode = extra.planCode || refMeta.planCode;

      return {
        type: parsed?.type || "TRANSACTION",
        providerEventId: `paymob:tx:${txObj.id}:${status}`,
        providerPaymentId: String(txObj.id),
        amount: fromMinorUnits(txObj.amount_cents),
        currency: String(txObj.currency || "EGP").toUpperCase(),
        status,
        metadata: {
          organizationId,
          planCode,
          orderId: txObj.order?.id ? String(txObj.order.id) : null,
          merchantOrderId: txObj.order?.merchant_order_id || null,
          sourceSubType: txObj.source_data?.sub_type || null,
        },
      };
    },

    async cancel(subscription) {
      return {
        cancelled: true,
        provider: "paymob",
        providerSubscriptionId: subscription.providerSubscriptionId || null,
      };
    },

    async refund(payment, options = {}) {
      const cfg = getConfig();
      if (!cfg.secretKey) {
        throw fail("PAYMOB_SECRET_KEY is required for refunds", 503);
      }

      const amountCents = toMinorUnits(options.amount ?? payment.amount);
      const base = cfg.baseUrl.replace(/\/+$/, "");

      const res = await fetchFn(`${base}/api/acceptance/void_refund/refund`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Token ${cfg.secretKey}`,
        },
        body: JSON.stringify({
          transaction_id: Number(payment.providerPaymentId) || payment.providerPaymentId,
          amount_cents: amountCents,
        }),
        signal: AbortSignal.timeout(15000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw fail(
          `Paymob refund failed (HTTP ${res.status})${errText ? `: ${errText.slice(0, 200)}` : ""}`,
          502,
        );
      }

      const data = await res.json().catch(() => ({}));
      return {
        refunded: true,
        provider: "paymob",
        providerPaymentId: payment.providerPaymentId,
        refundTransactionId: data?.id ? String(data.id) : null,
      };
    },
  });

const adapterPaymob = createPaymobAdapter();
export default adapterPaymob;
