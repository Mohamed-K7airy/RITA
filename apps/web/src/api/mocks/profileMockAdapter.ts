import type { LivingBusinessProfile } from "@/api/contracts";

const PROFILE_STORAGE_KEY = "rita.living_profile.v1";

/**
 * Isolated mock adapter for GET / PATCH /api/v1/businesses/{id}/profile (S1-01).
 * Persists user edits in localStorage until the backend API is connected.
 * Performs ZERO financial calculations.
 */
export const INITIAL_MOCK_PROFILE: LivingBusinessProfile = {
  business_id: "biz_77a1",
  locale: "en",
  currency: "USD",
  stage: "growth",
  last_updated_at: "2026-12-15T18:00:00.000Z",
  overview: {
    name: "Nile Commerce Co.",
    industry: "ecommerce",
    model: "d2c_cod",
    location: "Cairo, Egypt",
    size: "11_50",
    description:
      "Direct-to-consumer lifestyle & personal care brand scaling across Egypt and GCC with Meta Ads and WhatsApp retention.",
  },
  facts: [
    {
      fact_id: "fct_rev_01",
      business_id: "biz_77a1",
      key: "monthly_revenue",
      value: 48500,
      unit: "USD",
      provenance_type: "user_data",
      source_ref: "Owner onboarding intake",
      confidence: 0.95,
      as_of: "2026-12-10",
      version: 2,
    },
    {
      fact_id: "fct_exp_01",
      business_id: "biz_77a1",
      key: "monthly_expenses",
      value: 34200,
      unit: "USD",
      provenance_type: "user_data",
      source_ref: "Owner monthly P&L summary",
      confidence: 0.92,
      as_of: "2026-12-10",
      version: 1,
    },
    {
      fact_id: "fct_ops_01",
      business_id: "biz_77a1",
      key: "operating_costs",
      value: 11800,
      unit: "USD",
      provenance_type: "estimated",
      source_ref: "Estimated fixed overhead (warehouse, staff, tools)",
      confidence: 0.8,
      as_of: "2026-12-10",
      version: 1,
    },
    {
      fact_id: "fct_mgn_01",
      business_id: "biz_77a1",
      key: "profit_margin",
      value: 0.295,
      unit: "ratio",
      provenance_type: "computed",
      source_ref: "core/engine v1 — gross & net margin baseline",
      confidence: 1.0,
      as_of: "2026-12-12",
      version: 1,
    },
    {
      fact_id: "fct_cac_01",
      business_id: "biz_77a1",
      key: "customer_acquisition_cost",
      value: 9.8,
      unit: "USD",
      provenance_type: "sourced",
      source_ref: "Meta Ads Manager export — last 30 days",
      confidence: 0.96,
      as_of: "2026-12-12",
      version: 2,
    },
    {
      fact_id: "fct_aov_01",
      business_id: "biz_77a1",
      key: "avg_order_value",
      value: 46.5,
      unit: "USD",
      provenance_type: "user_data",
      source_ref: "Sales sheet aggregate (1,248 orders)",
      confidence: 0.98,
      as_of: "2026-12-12",
      version: 1,
    },
    {
      fact_id: "fct_cod_01",
      business_id: "biz_77a1",
      key: "cod_return_rate",
      value: 0.22,
      unit: "ratio",
      provenance_type: "user_data",
      source_ref: "Courier settlement report",
      confidence: 0.95,
      as_of: "2026-12-12",
      version: 2,
    },
    {
      fact_id: "fct_opt_01",
      business_id: "biz_77a1",
      key: "optimal_uplift_pct",
      value: 0.194,
      unit: "ratio",
      provenance_type: "optimized",
      source_ref: "core/optimization — BudgetAllocationModel",
      confidence: 1.0,
      as_of: "2026-12-14",
      version: 1,
    },
  ],
  assumptions: {
    assumptions: [
      "Repeat buyers order 1.6x within 90 days when contacted on WhatsApp.",
      "Courier COD fee remains 3.5% of collected order value.",
    ],
    constraints: [
      "Weekly fulfilment capacity capped at 400 orders/week.",
      "Working capital ceiling requires 14-day courier cash settlement.",
    ],
    growth_targets: [
      "Reduce COD return rate below 15% within 60 days.",
      "Grow profitable monthly orders by +25% without exceeding fulfilment cap.",
    ],
    available_budget: 3000,
    budget_currency: "USD",
    provenance_type: "user_data",
    as_of: "2026-12-14",
    version: 1,
  },
  diagnostic: {
    current_step: 0,
    completed: false,
    primary_bottleneck: "high_return_rate",
    active_channels: ["meta_ads", "whatsapp"],
    saved_at: null,
  },
};

export function loadMockProfile(): LivingBusinessProfile {
  if (typeof window === "undefined") return INITIAL_MOCK_PROFILE;
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return INITIAL_MOCK_PROFILE;
    const parsed = JSON.parse(raw) as LivingBusinessProfile;
    if (parsed && parsed.business_id && Array.isArray(parsed.facts)) {
      return parsed;
    }
  } catch {
    // Ignore invalid local cache
  }
  return INITIAL_MOCK_PROFILE;
}

export async function saveMockProfile(
  profile: LivingBusinessProfile,
): Promise<LivingBusinessProfile> {
  await new Promise((resolve) => window.setTimeout(resolve, 180));
  const updated: LivingBusinessProfile = {
    ...profile,
    last_updated_at: new Date().toISOString(),
  };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage quota errors
    }
  }
  return updated;
}
