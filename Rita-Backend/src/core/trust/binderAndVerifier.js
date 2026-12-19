import Decimal from "decimal.js";
import { normalizeDigits } from "./numberRegistry.js";

const PLACEHOLDER_REGEX = /\[\[n:([A-Za-z0-9_-]+)\]\]/g;
const RAW_NUMBER_REGEX =
  /(?<![A-Za-z0-9_])(-?[0-9٠-٩۰-۹]+(?:[,٬][0-9٠-٩۰-۹]{3})*(?:[.٫][0-9٠-٩۰-۹]+)?(?:%|(?<!\s)[kKmM](?![A-Za-z0-9_])|\s+(?:ألف|الف|الاف|آلاف|مليون)(?![\u0600-\u06FF]))?)(?![A-Za-z0-9_])/g;

const ISO_DATE_REGEX = /\b\d{4}-\d{2}-\d{2}\b/g;
const SLASH_DATE_REGEX = /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g;

export const formatBoundValue = (entry, locale = "en") => {
  const num = Number(entry.rawValue);
  const loc = locale === "ar" ? "ar-EG" : "en-US";

  if (entry.unit === "currency" && entry.currency) {
    try {
      return new Intl.NumberFormat(loc, {
        style: "currency",
        currency: entry.currency,
        maximumFractionDigits: 2,
      }).format(num);
    } catch {
      return `${entry.rawValue} ${entry.currency}`;
    }
  }

  if (entry.unit === "ratio") {
    const pct = new Decimal(entry.rawValue).mul(100).toFixed(2);
    return `${pct}%`;
  }

  if (entry.unit === "percent") {
    return `${entry.rawValue}%`;
  }

  return new Intl.NumberFormat(loc, { maximumFractionDigits: 2 }).format(num);
};

const isExemptNumberContext = (text, startIndex, rawMatch) => {
  const normalized = normalizeDigits(rawMatch).replace(/,/g, "");

  // 1) Years (1900-2100) standing alone
  if (/^(19\d{2}|20\d{2}|2100)$/.test(normalized)) {
    return true;
  }

  // 2) Full date ranges around index (YYYY-MM-DD or DD/MM/YYYY)
  const windowStart = Math.max(0, startIndex - 12);
  const windowEnd = Math.min(text.length, startIndex + rawMatch.length + 12);
  const slice = normalizeDigits(text.slice(windowStart, windowEnd));
  const localPos = startIndex - windowStart;

  for (const dateRx of [ISO_DATE_REGEX, SLASH_DATE_REGEX]) {
    dateRx.lastIndex = 0;
    let m;
    while ((m = dateRx.exec(slice)) !== null) {
      if (localPos >= m.index && localPos < m.index + m[0].length) {
        return true;
      }
    }
  }

  // 3) List / step numbering: e.g. line start "1. ", "2) ", "Step 1", "الخطوة 2"
  const before = text.slice(Math.max(0, startIndex - 15), startIndex);
  const after = text.slice(
    startIndex + rawMatch.length,
    startIndex + rawMatch.length + 3,
  );

  if (/^\d{1,2}$/.test(normalized)) {
    if (/(?:^|\n)\s*[-*]?\s*$/.test(before) && /^[.)]\s/.test(after)) {
      return true;
    }
    if (/(?:step|phase|priority|الخطوة|خطوة|مرحلة|أولوية)\s+$/i.test(before)) {
      return true;
    }
  }

  return false;
};

/**
 * Binds [[n:<bindingId>]] placeholders and scans any remaining raw numbers
 * against the per-turn NumberRegistry (Architecture §4 #2-#3).
 */
const DUPLICATE_UNIT_AFTER_SENTINEL_REGEX =
  /(@@BOUND_(\d+)@@)[\s\u200E\u200F\u202F\u00A0]*(?:ج\.م\.?|جنيه(?:\s+مصري)?|EGP|USD|SAR|AED|EUR|GBP|ر\.س\.?|د\.إ\.?|\$|€|£|%)+/gi;

const stripDuplicateUnitSuffix = (text, boundSegments) =>
  String(text || "").replace(
    DUPLICATE_UNIT_AFTER_SENTINEL_REGEX,
    (full, sentinel, idxStr) => {
      const boundVal = String(boundSegments[Number(idxStr)] || "");
      const tail = full.slice(sentinel.length).trim();
      if (!tail) return full;
      const tailLower = tail.toLowerCase();
      const valLower = boundVal.toLowerCase();
      const hasCurrency =
        /(?:ج\.م|egp|usd|sar|aed|eur|gbp|ر\.س|د\.إ|\$|€|£)/i.test(valLower);
      const hasPercent = valLower.includes("%");
      if (hasPercent && tailLower.startsWith("%")) return sentinel;
      if (
        hasCurrency &&
        /(?:ج\.م|جنيه|egp|usd|sar|aed|eur|gbp|ر\.س|د\.إ|\$|€|£)/i.test(tailLower)
      ) {
        return sentinel;
      }
      return full;
    },
  );

export const bindAndVerifyText = ({ text, registry, locale = "en" }) => {
  const usedBindings = [];
  const unknownPlaceholders = [];

  // Temporarily replace valid placeholders with sentinel tokens so raw scan skips bound outputs
  const boundSegments = [];
  const withSentinels = String(text || "").replace(
    PLACEHOLDER_REGEX,
    (full, bindingId) => {
      const entry = registry.get(bindingId);
      if (!entry) {
        unknownPlaceholders.push(full);
        return full;
      }
      const formattedValue = formatBoundValue(entry, locale);
      usedBindings.push({
        bindingId: entry.bindingId,
        factId: entry.factId,
        computationId: entry.computationId,
        key: entry.key,
        rawValue: entry.rawValue,
        formattedValue,
        provenanceType: entry.provenanceType,
      });
      const idx = boundSegments.length;
      boundSegments.push(formattedValue);
      return `@@BOUND_${idx}@@`;
    },
  );

  // Scan raw numbers outside bound placeholders
  let verifiedRawCount = 0;
  const unverifiedNumbers = [];
  const unverifiedSpans = [];

  RAW_NUMBER_REGEX.lastIndex = 0;
  let match;
  while ((match = RAW_NUMBER_REGEX.exec(withSentinels)) !== null) {
    const raw = match[1];
    const startIndex = match.index;

    // Skip sentinel indices @@BOUND_0@@
    const surrounding = withSentinels.slice(
      Math.max(0, startIndex - 8),
      startIndex + raw.length + 2,
    );
    if (/@@BOUND_\d+@@/.test(surrounding)) continue;

    // Skip unknown placeholder IDs like [[n:n99]] (already tracked in unknownPlaceholders)
    const beforePlaceholder = withSentinels.slice(
      Math.max(0, startIndex - 5),
      startIndex + raw.length + 2,
    );
    if (/\[\[n:[A-Za-z0-9_-]+\]\]/.test(beforePlaceholder)) continue;

    if (isExemptNumberContext(withSentinels, startIndex, raw)) {
      continue;
    }

    if (registry.isValueAllowed(raw)) {
      verifiedRawCount += 1;
    } else {
      unverifiedNumbers.push(raw);
      unverifiedSpans.push({ start: startIndex, end: startIndex + raw.length, raw });
    }
  }

  // Restore bound segments (stripping any immediately duplicated currency/% unit emitted by the LLM)
  const dedupedWithSentinels = stripDuplicateUnitSuffix(withSentinels, boundSegments);
  const boundText = dedupedWithSentinels.replace(
    /@@BOUND_(\d+)@@/g,
    (_m, idx) => boundSegments[Number(idx)],
  );

  return {
    boundText,
    withSentinels: dedupedWithSentinels,
    boundSegments,
    usedBindings,
    unknownPlaceholders,
    unverifiedNumbers,
    unverifiedSpans,
    verifiedCount: usedBindings.length + verifiedRawCount,
    totalUnverified: unverifiedNumbers.length + unknownPlaceholders.length,
  };
};

export const maskUnverifiedInText = ({ analysis, locale = "en" }) => {
  const maskLabel = locale === "ar" ? "[غير موثق]" : "[unverified]";
  let text = analysis.withSentinels;

  // Mask raw unverified spans from end to start to preserve offsets
  const spans = [...analysis.unverifiedSpans].sort((a, b) => b.start - a.start);
  for (const span of spans) {
    text = text.slice(0, span.start) + maskLabel + text.slice(span.end);
  }

  // Mask unknown placeholders
  for (const ph of analysis.unknownPlaceholders) {
    text = text.replaceAll(ph, maskLabel);
  }

  // Restore valid bound values
  const maskedText = text.replace(
    /@@BOUND_(\d+)@@/g,
    (_m, idx) => analysis.boundSegments[Number(idx)],
  );

  return {
    maskedText,
    maskedCount: analysis.totalUnverified,
  };
};
