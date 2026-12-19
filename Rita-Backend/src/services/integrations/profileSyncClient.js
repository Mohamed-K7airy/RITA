import env from "../../config/env.js";
import { buildSignedHeaders } from "../../core/orBridge/signer.js";
import logger from "../../utils/logger.js";

const postSigned = async (path, payload) => {
  if (env.NODE_ENV === "test") return null;
  if (!env.OR_SERVICE_URL || !env.OR_HMAC_SECRET) return null;

  const url = `${env.OR_SERVICE_URL.replace(/\/+$/, "")}${path}`;
  const rawBody = JSON.stringify(payload);
  const headers = buildSignedHeaders({
    rawBody,
    secret: env.OR_HMAC_SECRET,
    serviceToken: env.OR_SERVICE_TOKEN,
  });

  const res = await fetch(url, {
    method: "POST",
    headers,
    body: rawBody,
    signal: AbortSignal.timeout(Math.max(env.OR_TIMEOUT_MS || 5000, 8000)),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  }

  return res.json();
};

export const syncBusinessToSupabase = (business) => {
  if (!business || env.NODE_ENV === "test") return;
  const businessId = String(business._id || business.id || "");
  if (!businessId) return;

  postSigned("/v1/profile/business", {
    businessId,
    name: business.name || "",
    niche: business.niche || "ecommerce",
    locale: business.locale || "en",
    currency: business.baseCurrency || business.currency || "EGP",
    stage: business.stage || "growth",
    bottleneck: business.bottleneck || "unknown",
  })
    .then((res) => {
      if (res) {
        logger.info({ businessId, name: business.name }, "Synced business to Supabase");
      }
    })
    .catch((err) => {
      logger.warn({ err: err.message, businessId }, "Supabase business sync failed (non-blocking)");
    });
};

export const syncFactsToSupabase = (businessId, facts) => {
  if (!businessId || !Array.isArray(facts) || facts.length === 0 || env.NODE_ENV === "test") {
    return;
  }
  const bizIdStr = String(businessId);
  const normalized = facts.map((f) => ({
    _id: String(f._id || f.id || ""),
    key: f.key,
    unit: f.unit,
    currency: f.currency || null,
    valueNumber:
      f.valueNumber !== undefined && f.valueNumber !== null ? String(f.valueNumber) : null,
    valueText: f.valueText !== undefined && f.valueText !== null ? String(f.valueText) : null,
    valueBool: f.valueBool !== undefined && f.valueBool !== null ? Boolean(f.valueBool) : null,
    provenanceType: f.provenanceType || "user_data",
    sourceRef: f.sourceRef || "rita-backend",
    confidence: typeof f.confidence === "number" ? f.confidence : 1.0,
    asOf: f.asOf instanceof Date ? f.asOf.toISOString() : f.asOf || null,
    version: f.version || 1,
  }));

  postSigned("/v1/profile/facts", {
    businessId: bizIdStr,
    facts: normalized,
  })
    .then((res) => {
      if (res) {
        logger.info(
          {
            businessId: bizIdStr,
            syncedCount: res.syncedCount,
            totalFacts: res.totalFacts,
            skipped: res.skipped?.length || 0,
          },
          "Synced facts to Supabase",
        );
      }
    })
    .catch((err) => {
      logger.warn(
        { err: err.message, businessId: bizIdStr },
        "Supabase facts sync failed (non-blocking)",
      );
    });
};
