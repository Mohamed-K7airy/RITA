import { canonicalJson } from "../../utils/canonicalJson.js";
import { sha256 } from "../../utils/hash.js";

/**
 * Pure Report Payload Builder & Zero-Hallucination Export Gate (Database design §3.21).
 * Rejects export if any included computation failed or any unverified number is present.
 */
export const buildReportPayload = ({
  business,
  computations = [],
  actionPlan = null,
  locale = "en",
  extraUnverifiedCount = 0,
}) => {
  if (!Array.isArray(computations) || computations.length === 0) {
    throw new Error("At least one verified computation is required to export a report");
  }

  let verifiedCount = 0;
  let unverifiedCount = Number(extraUnverifiedCount) || 0;

  const sections = [];

  for (const comp of computations) {
    if (comp.status !== "completed") {
      unverifiedCount += 1;
      continue;
    }

    const metrics = [];
    if (comp.output?.base && typeof comp.output.base === "object") {
      for (const [k, v] of Object.entries(comp.output.base)) {
        if (v !== null && v !== undefined) {
          metrics.push({ key: k, value: String(v), provenance: "computed" });
          verifiedCount += 1;
        }
      }
    }

    if (comp.objective) {
      for (const field of ["current", "optimal", "upliftPct"]) {
        if (comp.objective[field] !== null && comp.objective[field] !== undefined) {
          metrics.push({
            key: `objective.${field}`,
            value: String(comp.objective[field]),
            provenance: "optimized",
          });
          verifiedCount += 1;
        }
      }
    }

    sections.push({
      computationId: String(comp._id),
      kind: comp.kind,
      model: comp.model,
      modelVersion: comp.modelVersion,
      solverStatus: comp.solverStatus || null,
      metrics,
    });
  }

  const planSteps = actionPlan
    ? (actionPlan.steps || []).map((s) => ({
        order: s.order,
        title: s.title?.[locale] || s.title?.en || s.title?.ar || "",
        description:
          s.description?.[locale] || s.description?.en || s.description?.ar || "",
        status: s.status,
        playbookId: s.playbookId || null,
        playbookVersion: s.playbookVersion || null,
        baselineValue: s.baselineValue ?? null,
        targetValue: s.targetValue ?? null,
      }))
    : [];

  const payload = {
    schemaVersion: "1.0",
    locale,
    business: {
      name: business.name,
      niche: business.niche,
      baseCurrency: business.baseCurrency,
      stage: business.stage || null,
    },
    sections,
    actionPlan: actionPlan
      ? { version: actionPlan.version, status: actionPlan.status, steps: planSteps }
      : null,
  };

  const payloadHash = sha256(canonicalJson(payload));
  const trustSummary = {
    verified: verifiedCount,
    unverified: unverifiedCount,
  };

  return {
    payload,
    payloadHash,
    trustSummary,
    passedGate: unverifiedCount === 0 && verifiedCount > 0,
  };
};

export default buildReportPayload;
