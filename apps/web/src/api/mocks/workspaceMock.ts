import type { BusinessProfileSummary } from "@/api/contracts";

/**
 * Isolated Phase 1 mock adapter used ONLY while F-08 / S1-01 backend endpoints
 * are under development. Never import mock fixtures directly inside presentational components.
 */
export const MOCK_BUSINESS_SUMMARY: BusinessProfileSummary = {
  business_id: "biz_77a1",
  name: "Nile Commerce Co.",
  niche: "ecommerce",
  locale: "en",
  currency: "USD",
  stage: "growth",
  facts: [
    {
      fact_id: "fct_01j9x8k2",
      business_id: "biz_77a1",
      key: "cod_return_rate",
      value: 0.22,
      unit: "ratio",
      provenance_type: "user_data",
      source_ref: "Diagnostic session #1 — user input",
      confidence: 0.95,
      as_of: "2026-12-01",
      version: 2,
    },
    {
      fact_id: "fct_01j9x8k3",
      business_id: "biz_77a1",
      key: "net_margin_per_order",
      value: 14.2,
      unit: "USD",
      provenance_type: "computed",
      source_ref: "core/engine v1 — order unit economics",
      confidence: 1.0,
      as_of: "2026-12-01",
      version: 1,
    },
    {
      fact_id: "fct_01j9x8k4",
      business_id: "biz_77a1",
      key: "optimal_uplift_pct",
      value: 0.194,
      unit: "ratio",
      provenance_type: "optimized",
      source_ref: "core/optimization — BudgetAllocationModel",
      confidence: 1.0,
      as_of: "2026-12-01",
      version: 1,
    },
  ],
};
