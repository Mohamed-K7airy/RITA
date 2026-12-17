/**
 * Canonical API contracts aligned with Rita_Tech_Document.md (§8.1 - §8.3).
 * In production, schema types are generated from apps/api OpenAPI 3.1 via openapi-typescript.
 */

export type SupportedLocale = "en" | "ar";

export type SupportedCurrency = "USD" | "EGP" | "SAR" | "AED";

/** §8.1 Strict provenance values allowed by core/profile and core/trust */
export type ProvenanceType =
  | "user_data"
  | "sourced"
  | "computed"
  | "optimized"
  | "estimated";

export interface Fact {
  fact_id: string;
  business_id: string;
  key: string;
  value: number | string;
  unit: string;
  provenance_type: ProvenanceType;
  source_ref: string;
  confidence: number;
  as_of: string;
  version: number;
}

export interface BusinessProfileSummary {
  business_id: string;
  name: string;
  niche: string;
  locale: SupportedLocale;
  currency: SupportedCurrency;
  stage: string;
  facts: Fact[];
}

export interface BusinessOverview {
  name: string;
  industry: string;
  model: string;
  location: string;
  size: string;
  description: string;
}

export interface BusinessAssumptions {
  assumptions: string[];
  constraints: string[];
  growth_targets: string[];
  available_budget: number;
  budget_currency: SupportedCurrency;
  provenance_type: ProvenanceType;
  as_of: string;
  version: number;
}

export interface DiagnosticState {
  current_step: number;
  completed: boolean;
  primary_bottleneck: string;
  active_channels: string[];
  saved_at: string | null;
}

export interface LivingBusinessProfile {
  business_id: string;
  locale: SupportedLocale;
  currency: SupportedCurrency;
  stage: string;
  last_updated_at: string;
  overview: BusinessOverview;
  facts: Fact[];
  assumptions: BusinessAssumptions;
  diagnostic: DiagnosticState;
}

export type ActionStatus = "not_started" | "in_progress" | "completed";
export type ActionPriority = "critical" | "high" | "medium";
export type ActionEffort = "low" | "medium" | "high";

export interface BilingualText {
  en: string;
  ar: string;
}

export interface ImplementationSubStep {
  id: string;
  text: BilingualText;
  done: boolean;
}

export interface ActionPlanItem {
  step_id: string;
  order: 1 | 2 | 3;
  playbook_id: string;
  status: ActionStatus;
  priority: ActionPriority;
  effort: ActionEffort;
  estimated_duration: BilingualText;
  provenance_type: ProvenanceType;
  title: BilingualText;
  description: BilingualText;
  expected_impact: BilingualText;
  problem_addressed: BilingualText;
  recommended_action: BilingualText;
  reasoning: BilingualText;
  expected_outcome: BilingualText;
  required_resources: BilingualText[];
  success_metrics: Array<{
    term_id: string;
    label: BilingualText;
    target: BilingualText;
  }>;
  implementation_steps: ImplementationSubStep[];
  owner_note: string;
  updated_at: string;
}

export interface ThreeStepPlan {
  business_id: string;
  playbook_id: string;
  updated_at: string;
  steps: [ActionPlanItem, ActionPlanItem, ActionPlanItem];
}

export type GlossaryCategory = "marketing" | "finance" | "operations";

export interface GlossaryTerm {
  id: string;
  acronym: string;
  category: GlossaryCategory;
  term: BilingualText;
  definition: BilingualText;
  example: BilingualText;
  related_metric_key?: string;
}

/** S2-12: Financial Engine (/compute) & Operations Research (/optimize) contracts */
export type OrModelId =
  | "budget_allocation"
  | "pricing_mix"
  | "inventory_cashflow"
  | "sales_capacity";

export type ScenarioPresetId = "pessimistic" | "base" | "optimistic";

export type ChannelKey = "meta" | "retarget" | "whatsapp" | "google";

export interface ChannelAllocationInput {
  channel: ChannelKey;
  amount: number;
}

export interface WorkbenchScenarioInputs {
  preset: ScenarioPresetId;
  total_budget: number;
  weekly_fulfilment_cap: number;
  cod_return_rate_pct: number;
  target_net_profit: number;
  channels: Record<ChannelKey, number>;
}

export interface OrderEconomicsSummary {
  aov: number;
  cac: number;
  cod_return_rate: number;
  cost_per_order: number;
  contribution_margin: number;
  breakeven_cpa: number;
  breakeven_roas: number;
}

export interface ComputeResponse {
  business_id: string;
  currency: SupportedCurrency;
  provenance_type: ProvenanceType;
  as_of: string;
  kpis: {
    monthly_revenue: number;
    monthly_expenses: number;
    net_profit: number;
    profit_margin: number;
  };
  order_economics: OrderEconomicsSummary;
  expense_breakdown: Array<{
    key: "cogs" | "marketing" | "shipping_cod" | "operating";
    amount: number;
  }>;
  monthly_trend: Array<{
    period: string;
    revenue: number;
    expenses: number;
    net_profit: number;
  }>;
  scenarios: Record<
    ScenarioPresetId,
    {
      revenue: number;
      expenses: number;
      net_profit: number;
      profit_margin: number;
      roas: number;
    }
  >;
}

export interface OptimizeResponse {
  model_id: OrModelId;
  status: "OPTIMAL" | "RELAXED" | "INFEASIBLE";
  solver_ms: number;
  provenance_type: ProvenanceType;
  objective_uplift_pct: number;
  current_net_profit: number;
  optimal_net_profit: number;
  recommended_scenario: ScenarioPresetId;
  binding_constraint: BilingualText;
  shadow_price_insight: BilingualText;
  relaxation_guidance?: BilingualText;
  allocations: Array<{
    channel: ChannelKey;
    current: number;
    optimal: number;
  }>;
}

export interface SavedScenarioConfig {
  id: string;
  name: string;
  created_at: string;
  inputs: WorkbenchScenarioInputs;
}

/** S2-13: Unified ReportPayload & Export contracts (POST /api/v1/businesses/{id}/reports/export) */
export type ReportFormat = "pdf" | "docx";

export type ReportSectionKey =
  | "executive_summary"
  | "financial_scenarios"
  | "or_optimization"
  | "action_plan"
  | "provenance_footnotes";

export interface ReportExportRequest {
  business_id: string;
  format: ReportFormat;
  locale: SupportedLocale;
  sections: ReportSectionKey[];
}

export interface ReportExportRecord {
  export_id: string;
  format: ReportFormat;
  locale: SupportedLocale;
  file_name: string;
  created_at: string;
  share_url: string;
  expires_in_days: number;
  verified_numbers: number;
}

/** S3-07: Weekly Tracking (/check-ins) & Competitor Comparison (core/research) contracts */
export interface WeeklyCheckInEntry {
  checkin_id: string;
  week_label: string;
  date: string;
  expected_revenue: number;
  actual_revenue: number;
  expected_net_profit: number;
  actual_net_profit: number;
  actual_cod_return_rate: number;
  completed_steps_count: number;
  notes: string;
  provenance_type: ProvenanceType;
}

export type CompetitorSource = "google_places" | "google_trends" | "manual";

export interface CompetitorEntry {
  competitor_id: string;
  name: string;
  source: CompetitorSource;
  rating: number;
  review_count: number;
  avg_price_index: number;
  delivery_speed_days: number;
  cod_offered: boolean;
  demand_score: number;
  gap_insight: BilingualText;
  provenance_type: ProvenanceType;
}

export interface MarketSaturationSummary {
  saturation_score: number;
  trend_direction: "rising" | "stable" | "cooling";
  signal_summary: BilingualText;
  as_of: string;
}
