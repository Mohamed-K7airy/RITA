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

const RAW_NUM_REGEX =
  /-?\d[\d,]*(?:\.\d+)?(?:\s*(?:%|k|m|ألف|الف|الاف|آلاف|مليون))?/gi;

const SHORTHAND_MULTIPLIERS = Object.freeze({
  k: 1000,
  m: 1000000,
  ألف: 1000,
  الف: 1000,
  الاف: 1000,
  آلاف: 1000,
  مليون: 1000000,
});

const parseCleanDecimal = (raw) => {
  const norm = normalizeDigits(raw).trim();
  const multMatch = norm.match(
    /^(-?[\d,]+(?:\.\d+)?)\s*(k|m|ألف|الف|الاف|آلاف|مليون)$/i,
  );
  if (multMatch) {
    try {
      const base = new Decimal(multMatch[1].replace(/,/g, ""));
      const factor = SHORTHAND_MULTIPLIERS[multMatch[2].toLowerCase()] ?? 1;
      return base.mul(factor);
    } catch {
      return null;
    }
  }
  const cleaned = norm.replace(/,/g, "").replace(/%$/, "");
  try {
    return new Decimal(cleaned);
  } catch {
    return null;
  }
};

const addAllowedVariants = (set, numericList, dec, unit = null) => {
  if (!dec || !dec.isFinite()) return;
  set.add(dec.toFixed(0));
  set.add(dec.toFixed(1));
  set.add(dec.toFixed(2));
  set.add(dec.toFixed(4));
  set.add(dec.toString());
  numericList.push(dec.toNumber());

  // If stored as ratio (e.g. 0.20), allow equivalent percentage display (20, 20.00)
  if (unit === "ratio") {
    const pct = dec.mul(100);
    set.add(pct.toFixed(0));
    set.add(pct.toFixed(1));
    set.add(pct.toFixed(2));
    set.add(pct.toString());
    numericList.push(pct.toNumber());
  }
};

/**
 * Builds the per-turn Number Registry (Architecture §4 / Q1):
 * Sources:
 *  1) Current business facts
 *  2) Computations (engine / optimization) produced or referenced in this turn
 *  3) Numbers present in the current user message AND recent conversation history
 */
export const buildNumberRegistry = ({
  facts = [],
  computations = [],
  userMessage = "",
  history = [],
} = {}) => {
  const bindings = new Map();
  const allowedValues = new Set();
  const allowedNumbers = [];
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
    addAllowedVariants(allowedValues, allowedNumbers, dec, unit);
    return entry;
  };

  const registerNumericRecord = (record, prefix, { currency, provenanceType, computationId }) => {
    if (!record || typeof record !== "object") return;
    for (const [k, v] of Object.entries(record)) {
      if (v !== null && v !== undefined && /^-?\d+(?:\.\d+)?$/.test(String(v))) {
        const lower = k.toLowerCase();
        const unit =
          lower.includes("ratio") || lower.includes("rate")
            ? "ratio"
            : lower.includes("pct")
              ? "percent"
              : lower.includes("orders") || lower.includes("qty") || lower.includes("hours")
                ? "count"
                : "currency";
        register({
          key: `${prefix}.${k}`,
          rawValue: String(v),
          unit,
          currency: unit === "currency" ? currency : null,
          provenanceType,
          computationId,
        });
      }
    }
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
    const compCurrency = comp.output?.currency || null;

    if (comp.objective) {
      for (const field of ["current", "optimal", "upliftPct"]) {
        if (comp.objective[field] !== null && comp.objective[field] !== undefined) {
          register({
            key: `${comp.model}.${field}`,
            rawValue: String(comp.objective[field]),
            unit: field === "upliftPct" ? "percent" : "currency",
            currency: field === "upliftPct" ? null : compCurrency,
            provenanceType: prov,
            computationId: compId,
          });
        }
      }
    }

    if (comp.output?.base && typeof comp.output.base === "object") {
      registerNumericRecord(comp.output.base, `${comp.model}.base`, {
        currency: compCurrency,
        provenanceType: prov,
        computationId: compId,
      });
    }

    if (Array.isArray(comp.output?.scenarios)) {
      for (const sc of comp.output.scenarios) {
        if (sc?.metrics) {
          registerNumericRecord(
            sc.metrics,
            `${comp.model}.scenario_${sc.name || "alt"}`,
            {
              currency: compCurrency,
              provenanceType: prov,
              computationId: compId,
            },
          );
        }
      }
    }

    const sol = comp.output?.solution;
    if (sol && typeof sol === "object") {
      registerNumericRecord(sol, `${comp.model}.solution`, {
        currency: compCurrency,
        provenanceType: prov,
        computationId: compId,
      });
      for (const listKey of ["allocations", "orders", "items", "assignments"]) {
        if (Array.isArray(sol[listKey])) {
          for (const item of sol[listKey]) {
            const label =
              item.channelKey || item.sku || item.taskId || "item";
            registerNumericRecord(item, `${comp.model}.${label}`, {
              currency: compCurrency,
              provenanceType: prov,
              computationId: compId,
            });
          }
        }
      }
    }

    if (Array.isArray(comp.bindingConstraints)) {
      for (const bc of comp.bindingConstraints) {
        if (bc?.shadowPrice !== undefined && bc?.shadowPrice !== null) {
          register({
            key: `${comp.model}.shadow_${bc.name}`,
            rawValue: String(bc.shadowPrice),
            unit: "currency",
            currency: compCurrency,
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
        unit: match.trim().endsWith("%") ? "percent" : "count",
        provenanceType: "user_data",
      });
    }
  }

  // Allow numbers already stated in earlier turns of this same conversation (chat memory!)
  for (const msg of history) {
    if (!msg?.content) continue;
    const normHist = normalizeDigits(msg.content);
    const histMatches = normHist.match(RAW_NUM_REGEX) || [];
    for (const match of histMatches) {
      const dec = parseCleanDecimal(match);
      if (dec) {
        addAllowedVariants(
          allowedValues,
          allowedNumbers,
          dec,
          match.trim().endsWith("%") ? "percent" : null,
        );
      }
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
      if (
        allowedValues.has(dec.toString()) ||
        allowedValues.has(dec.toFixed(0)) ||
        allowedValues.has(dec.toFixed(1)) ||
        allowedValues.has(dec.toFixed(2)) ||
        allowedValues.has(dec.toFixed(4))
      ) {
        return true;
      }
      // Small rounding tolerance (<= 0.5% or 0.02 absolute) for display rounding
      const target = dec.toNumber();
      for (const ref of allowedNumbers) {
        const tol = Math.max(0.02, Math.abs(ref) * 0.005);
        if (Math.abs(target - ref) <= tol) {
          return true;
        }
      }
      return false;
    },
  };
};

export default buildNumberRegistry;
