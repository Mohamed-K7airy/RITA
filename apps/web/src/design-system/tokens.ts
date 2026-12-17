import type { ProvenanceType, SupportedCurrency } from "@/api/contracts";

export interface ProvenanceStyle {
  badgeClass: string;
  dotClass: string;
  i18nKey: `provenance.${ProvenanceType}`;
}

export const PROVENANCE_STYLES: Record<ProvenanceType, ProvenanceStyle> = {
  user_data: {
    badgeClass: "bg-slate-100 text-slate-700 border-slate-300",
    dotClass: "bg-slate-500",
    i18nKey: "provenance.user_data",
  },
  sourced: {
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
    dotClass: "bg-sky-500",
    i18nKey: "provenance.sourced",
  },
  computed: {
    badgeClass: "bg-indigo-50 text-indigo-800 border-indigo-200",
    dotClass: "bg-indigo-500",
    i18nKey: "provenance.computed",
  },
  optimized: {
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
    dotClass: "bg-emerald-500",
    i18nKey: "provenance.optimized",
  },
  estimated: {
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    dotClass: "bg-amber-500",
    i18nKey: "provenance.estimated",
  },
};

export const SUPPORTED_CURRENCIES: readonly SupportedCurrency[] = [
  "USD",
  "EGP",
  "SAR",
  "AED",
];

export const CHART_COLORS = {
  current: "#64748b",
  optimal: "#059669",
  pessimistic: "#e11d48",
  base: "#1d4ed8",
  optimistic: "#0d9488",
  constraint: "#d97706",
} as const;
