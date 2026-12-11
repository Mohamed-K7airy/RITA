import Decimal from "decimal.js";

const ARABIC_INDIC_MAP = {
  "٠": "0",
  "١": "1",
  "٢": "2",
  "٣": "3",
  "٤": "4",
  "٥": "5",
  "٦": "6",
  "٧": "7",
  "٨": "8",
  "٩": "9",
  "۰": "0",
  "۱": "1",
  "۲": "2",
  "۳": "3",
  "۴": "4",
  "۵": "5",
  "۶": "6",
  "۷": "7",
  "۸": "8",
  "۹": "9",
  "٫": ".",
  "٬": ",",
};

export const normalizeDigits = (text) =>
  String(text).replace(/[٠-٩۰-۹٫٬]/g, (ch) => ARABIC_INDIC_MAP[ch] ?? ch);

const RAW_NUM_REGEX = /-?\d[\d,]*(?:\.\d+)?%?/g;

const parseCleanDecimal = (raw) => {
  const cleaned = normalizeDigits(raw).replace(/,/g, "").replace(/%$/, "");
  try {
    return new Decimal(cleaned);
  } catch {
    return null;
  }
};

const addAllowedVariants = (set, dec, unit = null) => {
  if (!dec || !dec.isFinite()) return;
  set.add(dec.toFixed(0));
  set.add(dec.toFixed(2));
  set.add(dec.toFixed(4));
  set.add(dec.toString());

  // If stored as ratio (e.g. 0.20), allow equivalent percentage display (20, 20.00)
  if (unit === "ratio") {
    const pct = dec.mul(100);
    set.add(pct.toFixed(0));
    set.add(pct.toFixed(1));
    set.add(pct.toFixed(2));
    set.add(pct.toString());
  }
};

/**
 * Builds the per-turn Number Registry (Architecture §4 / Q1):
 * Sources:
 *  1) Current business facts
 *  2) Computations (engine / optimization) produced or referenced in this turn
 *  3) Numbers present in the current user message (tagged user_data)
 */
export const buildNumberRegistry = ({
  facts = [],
  computations = [],
  userMessage = "",
} = {}) => {
  const bindings = new Map();
  const allowedValues = new Set();
  let counter = 0;

  const register = ({
    key,
    rawValue,
    unit = "count",
    currency = null,
    provenanceType,
    factId = null,
    computationId = null,
  }) => {
    const dec = parseCleanDecimal(rawValue);
    if (!dec) return null;

    counter += 1;
    const bindingId = `n${counter}`;
    const entry = {
      bindingId,
      key,
      rawValue: dec.toString(),
      unit,
      currency,
      provenanceType,
      factId: factId ? String(factId) : null,
      computationId: computationId ? String(computationId) : null,
    };

    bindings.set(bindingId, entry);
    addAllowedVariants(allowedValues, dec, unit);
    return entry;
  };

  for (const fact of facts) {
    if (fact.valueNumber !== undefined && fact.valueNumber !== null) {
      register({
        key: fact.key,
        rawValue: String(fact.valueNumber),
        unit: fact.unit || "count",
        currency: fact.currency || null,
        provenanceType: fact.provenanceType || "user_data",
        factId: fact._id,
        computationId: fact.computationId || null,
      });
    }
  }

  for (const comp of computations) {
    const compId = comp._id ? String(comp._id) : null;
    const prov = comp.kind === "optimization" ? "optimized" : "computed";

    if (comp.objective) {
      for (const field of ["current", "optimal", "upliftPct"]) {
        if (comp.objective[field] !== null && comp.objective[field] !== undefined) {
          register({
            key: `${comp.model}.${field}`,
            rawValue: String(comp.objective[field]),
            unit: field === "upliftPct" ? "percent" : "currency",
            provenanceType: prov,
            computationId: compId,
          });
        }
      }
    }

    if (comp.output?.base && typeof comp.output.base === "object") {
      for (const [k, v] of Object.entries(comp.output.base)) {
        if (v !== null && v !== undefined && /^-?\d+(?:\.\d+)?$/.test(String(v))) {
          register({
            key: `${comp.model}.base.${k}`,
            rawValue: String(v),
            unit: k.toLowerCase().includes("ratio") || k.toLowerCase().includes("rate")
              ? "ratio"
              : "count",
            currency: comp.output.currency || null,
            provenanceType: prov,
            computationId: compId,
          });
        }
      }
    }
  }

  // Extract numbers from current user message as user_data
  const normalizedUserMsg = normalizeDigits(userMessage);
  const matches = normalizedUserMsg.match(RAW_NUM_REGEX) || [];
  for (const match of matches) {
    const dec = parseCleanDecimal(match);
    if (dec) {
      register({
        key: "user_input",
        rawValue: dec.toString(),
        unit: match.endsWith("%") ? "percent" : "count",
        provenanceType: "user_data",
      });
    }
  }

  return {
    bindings,
    allowedValues,
    list: () => Array.from(bindings.values()),
    get: (bindingId) => bindings.get(bindingId) || null,
    isValueAllowed: (rawNum) => {
      const dec = parseCleanDecimal(rawNum);
      if (!dec) return false;
      return (
        allowedValues.has(dec.toString()) ||
        allowedValues.has(dec.toFixed(0)) ||
        allowedValues.has(dec.toFixed(2)) ||
        allowedValues.has(dec.toFixed(4))
      );
    },
  };
};

export default buildNumberRegistry;
