import Decimal from "decimal.js";
import { normalizeDigits } from "../../trust/numberRegistry.js";

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF]/;

const MULTIPLIERS = Object.freeze({
  k: 1000,
  m: 1000000,
  ألف: 1000,
  الف: 1000,
  الاف: 1000,
  آلاف: 1000,
  مليون: 1000000,
});

const FRACTION_WORDS = Object.freeze({
  ربع: 0.25,
  خمس: 0.2,
  ثلث: 0.3333,
  تلت: 0.3333,
  نص: 0.5,
  نصف: 0.5,
  عشر: 0.1,
  quarter: 0.25,
  half: 0.5,
});

const GAP = "[^\\d،,.;!\\n؟]{0,24}";
const NUM = "(\\d+(?:,\\d{3})*(?:\\.\\d+)?)\\s*(%|k|m|ألف|الف|الاف|آلاف|مليون)?";

const FACT_PATTERNS = [
  {
    key: "monthly_ad_budget",
    unit: "currency",
    regex: new RegExp(
      `(?:monthly\\s+ad\\s*budget|ad\\s*budget|ad\\s*spend|marketing\\s*budget|budget|ميزاني[ةه](?:\\s+ال(?:إ|ا)علانات)?(?:\\s+الشهري[ةه])?|مصروف\\s*(?:ال)?(?:إ|ا)علانات|بصرف\\s*اعلانات|باصرف\\s*اعلانات|(?:إ|ا)علانات)${GAP}${NUM}`,
      "i",
    ),
  },
  {
    key: "avg_order_value",
    unit: "currency",
    regex: new RegExp(
      `(?:aov|avg\\s*order(?:\\s*value)?|average\\s*order(?:\\s*value)?|متوسط\\s*(?:قيم[ةه]\\s*)?(?:الطلب|الأوردر|الاوردر|السلة)|سعر\\s*(?:الطلب|الأوردر|الاوردر|المنتج)|(?:الأوردر|الاوردر)\\s*(?:بـ|ب\\s+))${GAP}${NUM}`,
      "i",
    ),
  },
  {
    key: "cogs_per_order",
    unit: "currency",
    regex: new RegExp(
      `(?:cogs|product\\s*cost|unit\\s*cost|cost\\s*of\\s*goods|تكلف[ةه]\\s*(?:البضاع[ةه]|المنتج|الطلب)|البضاع[ةه]\\s*(?:بتكلفني|بـ|ب\\s+))${GAP}${NUM}`,
      "i",
    ),
  },
  {
    key: "shipping_cost_per_order",
    unit: "currency",
    regex: new RegExp(
      `(?:shipping(?:\\s*cost)?|delivery\\s*cost|تكلف[ةه]\\s*الشحن|مصاريف\\s*الشحن|الشحن|شحن)${GAP}${NUM}`,
      "i",
    ),
  },
  {
    key: "variable_cost_per_order",
    unit: "currency",
    regex: new RegExp(
      `(?:packaging(?:\\s*(?:and|&)\\s*handling)?(?:\\s*cost)?|handling(?:\\s*cost)?|fulfillment(?:\\s*cost)?|(?:extra|additional)?\\s*variable\\s*(?:operating\\s*)?cost(?:\\s*per\\s*order)?|(?:ال)?مصاريف\\s*(?:ال)?تشغيلي[ةه]\\s*(?:ال)?متغير[ةه](?:\\s*(?:ال)?(?:إ|ا)ضافي[ةه])?(?:\\s*لكل\\s*(?:طلب|أوردر|اوردر))?(?:\\s*\\([^)]{0,30}\\))?|تغليف\\s*ومناول[ةه]|تكلف[ةه]\\s*(?:ال)?تغليف|تغليف|مناول[ةه])${GAP}${NUM}`,
      "i",
    ),
  },
  {
    key: "return_rate",
    unit: "ratio",
    regex: new RegExp(
      `(?:cod\\s*return\\s*rate|return\\s*rate|returns|نسب[ةه]\\s*(?:ال)?مرتجع(?:ات)?|(?:ال)?مرتجع(?:ات)?)${GAP}${NUM}`,
      "i",
    ),
  },
  {
    key: "payment_fee_rate",
    unit: "ratio",
    regex: new RegExp(
      `(?:payment\\s*fee(?:\\s*rate)?|gateway\\s*fee|رسوم\\s*(?:ال)?دفع|عمول[ةه]\\s*(?:ال)?دفع)${GAP}${NUM}`,
      "i",
    ),
  },
  {
    key: "cac",
    unit: "currency",
    regex: new RegExp(
      `(?:blended\\s*cac|cac|cpa|تكلف[ةه]\\s*(?:ال)?استحواذ|تكلف[ةه]\\s*(?:ال)?عميل|سعر\\s*(?:ال)?رسالة)${GAP}${NUM}`,
      "i",
    ),
  },
  {
    key: "monthly_orders",
    unit: "count",
    regex: new RegExp(
      `(?:monthly\\s*orders|orders\\s*(?:per|\\/)\\s*month|عدد\\s*(?:ال)?طلبات|طلبات\\s*شهري[ةه]|طلبات\\s*في\\s*الشهر|أوردر\\s*في\\s*الشهر|اوردر\\s*في\\s*الشهر)${GAP}${NUM}`,
      "i",
    ),
  },
  {
    key: "monthly_fixed_costs",
    unit: "currency",
    regex: new RegExp(
      `(?:monthly\\s*fixed\\s*costs?|fixed\\s*costs?|overhead|مصاريف\\s*ثابت[ةه]|تكاليف\\s*ثابت[ةه]|مصروفات\\s*ثابت[ةه])${GAP}${NUM}`,
      "i",
    ),
  },
  {
    key: "available_working_capital",
    unit: "currency",
    regex: new RegExp(
      `(?:available\\s*working\\s*capital|working\\s*capital|cash\\s*on\\s*hand|cash\\s*limit|السيول[ةه]|سيول[ةه]|رأس\\s*المال)${GAP}${NUM}`,
      "i",
    ),
  },
  {
    key: "monthly_sales_capacity_hours",
    unit: "count",
    regex: new RegExp(
      `(?:sales\\s*capacity\\s*hours|capacity\\s*hours|ساعات\\s*(?:فريق\\s*)?(?:ال)?مبيعات)${GAP}${NUM}`,
      "i",
    ),
  },
];

const RETURN_FRACTION_REGEX =
  /(?:نسب[ةه]\s*(?:ال)?مرتجع(?:ات)?|(?:ال)?مرتجع(?:ات)?|return\s*rate)[^\d،,.;!\n؟]{0,20}(ربع|خمس|ثلث|تلت|نص|نصف|عشر|quarter|half)/i;

export const detectMessageLocale = (text, fallback = "en") => {
  if (!text || !String(text).trim()) return fallback;
  return ARABIC_CHAR_REGEX.test(String(text)) ? "ar" : "en";
};

/**
 * Deterministic bilingual (EN + Egyptian/MSA Arabic) fact extractor for live chat.
 * Extracts only explicitly stated canonical business numbers — never guesses.
 */
export const extractFactsFromMessage = (message, currency = "EGP") => {
  if (!message || typeof message !== "string") return [];
  const normalized = normalizeDigits(message);
  const byKey = new Map();

  for (const spec of FACT_PATTERNS) {
    const match = spec.regex.exec(normalized);
    if (!match) continue;

    const rawNum = match[1].replace(/,/g, "");
    const suffix = (match[2] || "").trim().toLowerCase();
    let dec;
    try {
      dec = new Decimal(rawNum);
    } catch {
      continue;
    }

    if (suffix && MULTIPLIERS[suffix]) {
      dec = dec.mul(MULTIPLIERS[suffix]);
    }

    if (spec.unit === "ratio") {
      if (suffix === "%" || dec.gt(1)) {
        dec = dec.div(100);
      }
      if (dec.lt(0) || dec.gte(1)) continue;
      byKey.set(spec.key, {
        key: spec.key,
        valueNumber: dec.toFixed(4),
        unit: "ratio",
        provenanceType: "user_data",
        sourceRef: "Chat message",
        confidence: 0.95,
      });
    } else if (spec.unit === "currency") {
      if (dec.lt(0)) continue;
      byKey.set(spec.key, {
        key: spec.key,
        valueNumber: dec.toFixed(2),
        unit: "currency",
        currency,
        provenanceType: "user_data",
        sourceRef: "Chat message",
        confidence: 0.95,
      });
    } else {
      if (dec.lte(0)) continue;
      byKey.set(spec.key, {
        key: spec.key,
        valueNumber: dec.toFixed(0),
        unit: "count",
        provenanceType: "user_data",
        sourceRef: "Chat message",
        confidence: 0.95,
      });
    }
  }

  // Handle colloquial Arabic/English fraction words for return rate (e.g. "المرتجع ربع الطلبات")
  if (!byKey.has("return_rate")) {
    const fracMatch = RETURN_FRACTION_REGEX.exec(normalized);
    if (fracMatch) {
      const ratio = FRACTION_WORDS[fracMatch[1].toLowerCase()];
      if (ratio !== undefined) {
        byKey.set("return_rate", {
          key: "return_rate",
          valueNumber: new Decimal(ratio).toFixed(4),
          unit: "ratio",
          provenanceType: "user_data",
          sourceRef: "Chat message",
          confidence: 0.9,
        });
      }
    }
  }

  return Array.from(byKey.values());
};

export default extractFactsFromMessage;
