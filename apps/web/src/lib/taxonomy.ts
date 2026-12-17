import type {
  Bottleneck,
  BusinessNiche,
  BusinessStage,
  ChannelType,
  CostCategory,
  CostPeriod,
  OrModelId,
  ProvenanceType,
  SupportedCurrency,
} from "@/api/types";

/** Single source of truth aligned 1:1 with Rita-Backend/src/config/taxonomy.js */
export const SUPPORTED_CURRENCIES: readonly SupportedCurrency[] = [
  "EGP",
  "USD",
  "SAR",
  "AED",
];

export const BUSINESS_NICHES: readonly BusinessNiche[] = [
  "ecommerce",
  "retail",
  "pharmacy",
  "clinic",
  "restaurant",
  "saas",
  "services",
  "other",
];

export const BUSINESS_STAGES: readonly BusinessStage[] = [
  "idea",
  "first_customers",
  "growth",
  "scaling",
];

export const BOTTLENECKS: readonly Bottleneck[] = [
  "high_return_rate",
  "low_net_margin",
  "high_cac",
  "cashflow_crunch",
  "inventory_stockout",
  "slow_inventory_turnover",
  "low_conversion_rate",
  "sales_capacity_limit",
  "other",
];

export const CHANNEL_TYPES: readonly ChannelType[] = [
  "acquisition",
  "retargeting",
  "search",
  "whatsapp_reactivation",
  "other",
];

export const COST_CATEGORIES: readonly CostCategory[] = [
  "fixed",
  "variable",
  "advertising",
  "logistics",
  "payroll",
  "other",
];

export const COST_PERIODS: readonly CostPeriod[] = [
  "monthly",
  "weekly",
  "one_time",
];

export const OR_MODELS: readonly OrModelId[] = [
  "budget_allocation",
  "pricing_product_mix",
  "inventory_cashflow",
  "sales_capacity",
];

export interface ProvenanceStyle {
  badgeClass: string;
  dotClass: string;
  i18nKey: `provenance.${ProvenanceType}`;
}

export const PROVENANCE_STYLES: Record<ProvenanceType, ProvenanceStyle> = {
  user_data: {
    badgeClass:
      "bg-zinc-500/12 text-zinc-700 border-zinc-500/25 dark:text-zinc-300",
    dotClass: "bg-zinc-400",
    i18nKey: "provenance.user_data",
  },
  sourced: {
    badgeClass:
      "bg-sky-500/12 text-sky-700 border-sky-500/25 dark:text-sky-300",
    dotClass: "bg-sky-500",
    i18nKey: "provenance.sourced",
  },
  computed: {
    badgeClass:
      "bg-indigo-500/12 text-indigo-700 border-indigo-500/25 dark:text-indigo-300",
    dotClass: "bg-indigo-500",
    i18nKey: "provenance.computed",
  },
  optimized: {
    badgeClass:
      "bg-emerald-500/12 text-emerald-700 border-emerald-500/25 dark:text-emerald-300",
    dotClass: "bg-emerald-500",
    i18nKey: "provenance.optimized",
  },
  estimated: {
    badgeClass:
      "bg-amber-500/12 text-amber-700 border-amber-500/25 dark:text-amber-300",
    dotClass: "bg-amber-500",
    i18nKey: "provenance.estimated",
  },
};

export const CHART_COLORS = {
  current: "#71717a",
  optimal: "#10b981",
  pessimistic: "#f43f5e",
  base: "#4f8bff",
  optimistic: "#14b8a6",
  constraint: "#f59e0b",
} as const;
