import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Gauge,
  Sparkles,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { OrModelId, SupportedLocale } from "@/api/contracts";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CurrencyAmount } from "@/design-system/components/CurrencyAmount";
import { ProvenanceBadge } from "@/design-system/components/ProvenanceBadge";
import { CHART_COLORS } from "@/design-system/tokens";
import { formatCurrency } from "@/i18n/formatters";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/stores/uiStore";
import { useWorkbenchStore } from "@/stores/workbenchStore";
import { trackEvent } from "@/telemetry/telemetryClient";

const OR_MODELS: OrModelId[] = [
  "budget_allocation",
  "pricing_mix",
  "inventory_cashflow",
  "sales_capacity",
];

export function OrWorkbenchSection() {
  const { t, i18n } = useTranslation();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";
  const currency = useUiStore((s) => s.currency);

  const selectedModel = useWorkbenchStore((s) => s.selectedModel);
  const inputs = useWorkbenchStore((s) => s.inputs);
  const compute = useWorkbenchStore((s) => s.computeResult);
  const optimize = useWorkbenchStore((s) => s.optimizeResult);
  const setSelectedModel = useWorkbenchStore((s) => s.setSelectedModel);
  const updateInputs = useWorkbenchStore((s) => s.updateInputs);

  const scenarioComparisonData = [
    {
      name: t("workbench.presets.pessimistic"),
      netProfit: compute.scenarios.pessimistic.net_profit,
    },
    {
      name: t("workbench.presets.base"),
      netProfit: compute.scenarios.base.net_profit,
    },
    {
      name: t("workbench.presets.optimistic"),
      netProfit: compute.scenarios.optimistic.net_profit,
    },
    {
      name: t("workbench.or.optimalBarLabel"),
      netProfit: optimize.optimal_net_profit,
    },
  ];

  const statusTone =
    optimize.status === "OPTIMAL"
      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
      : optimize.status === "RELAXED"
        ? "border-amber-200 bg-amber-50 text-amber-950"
        : "border-rose-200 bg-rose-50 text-rose-950";

  return (
    <div className="space-y-4 text-start">
      {/* OR Model Selector */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
          <div className="space-y-0.5">
            <CardTitle className="inline-flex items-center gap-1.5 text-sm">
              <Cpu className="size-4 text-brand-blue" />
              <span>{t("workbench.or.modelSelectorTitle")}</span>
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              {t("workbench.or.modelSelectorSubtitle")}
            </p>
          </div>
          <ProvenanceBadge type="optimized" />
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {OR_MODELS.map((modelId) => {
              const active = selectedModel === modelId;
              return (
                <button
                  key={modelId}
                  type="button"
                  onClick={() => {
                    setSelectedModel(modelId, currency);
                    trackEvent({
                      name: "or_model_changed",
                      properties: { model_id: modelId, locale },
                    });
                  }}
                  className={cn(
                    "rounded-lg border p-3 text-start transition-colors cursor-pointer",
                    active
                      ? "border-brand-blue bg-accent text-accent-foreground"
                      : "border-border bg-card text-foreground hover:bg-secondary/60",
                  )}
                >
                  <p className="text-xs font-semibold">
                    {t(`workbench.or.models.${modelId}.title`)}
                  </p>
                  <p className="mt-0.5 text-[11px] opacity-80">
                    {t(`workbench.or.models.${modelId}.solver`)}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Operational Constraints Sliders */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="space-y-1.5 rounded-lg border bg-slate-50/80 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">
                  {t("workbench.or.constraints.fulfilmentCap")}
                </span>
                <span className="font-mono font-semibold tabular-nums" dir="ltr">
                  {inputs.weekly_fulfilment_cap}
                </span>
              </div>
              <input
                type="range"
                min={150}
                max={800}
                step={25}
                value={inputs.weekly_fulfilment_cap}
                aria-label={t("workbench.or.constraints.fulfilmentCap")}
                onChange={(e) =>
                  updateInputs(
                    { weekly_fulfilment_cap: Number(e.target.value) },
                    currency,
                  )
                }
                className="w-full accent-brand-blue cursor-pointer"
              />
            </div>

            <div className="space-y-1.5 rounded-lg border bg-slate-50/80 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">
                  {t("workbench.or.constraints.codReturn")}
                </span>
                <span className="font-mono font-semibold tabular-nums" dir="ltr">
                  {inputs.cod_return_rate_pct}%
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={40}
                step={1}
                value={inputs.cod_return_rate_pct}
                aria-label={t("workbench.or.constraints.codReturn")}
                onChange={(e) =>
                  updateInputs(
                    { cod_return_rate_pct: Number(e.target.value) },
                    currency,
                  )
                }
                className="w-full accent-brand-blue cursor-pointer"
              />
            </div>

            <div className="space-y-1.5 rounded-lg border bg-slate-50/80 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">
                  {t("workbench.or.constraints.targetProfit")}
                </span>
                <CurrencyAmount
                  value={inputs.target_net_profit}
                  currency={currency}
                  className="text-xs font-semibold"
                />
              </div>
              <input
                type="range"
                min={5000}
                max={30000}
                step={500}
                value={inputs.target_net_profit}
                aria-label={t("workbench.or.constraints.targetProfit")}
                onChange={(e) =>
                  updateInputs(
                    { target_net_profit: Number(e.target.value) },
                    currency,
                  )
                }
                className="w-full accent-brand-blue cursor-pointer"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Solver Result + Shadow Price + Relaxation */}
      <div className={cn("rounded-xl border p-4 space-y-3", statusTone)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {optimize.status === "OPTIMAL" ? (
              <CheckCircle2 className="size-4 text-emerald-600" />
            ) : (
              <AlertTriangle className="size-4 text-amber-600" />
            )}
            <span className="text-sm font-semibold">
              {t(`workbench.or.status.${optimize.status}`)}
            </span>
            <Badge variant="outline" className="bg-white/80 font-mono text-[11px]">
              {optimize.solver_ms}ms
            </Badge>
          </div>

          <Badge variant="accent" className="gap-1">
            <Sparkles className="size-3" />
            <span>
              {t("workbench.or.recommendedTag")}:{" "}
              {t(`workbench.presets.${optimize.recommended_scenario}`)}
            </span>
          </Badge>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg bg-white/80 p-3">
            <p className="text-[11px] text-muted-foreground">
              {t("workbench.or.currentProfit")}
            </p>
            <CurrencyAmount
              value={optimize.current_net_profit}
              currency={currency}
              className="mt-1 text-base font-bold text-foreground"
            />
          </div>

          <div className="rounded-lg bg-white/80 p-3">
            <p className="text-[11px] text-muted-foreground">
              {t("workbench.or.optimalProfit")}
            </p>
            <CurrencyAmount
              value={optimize.optimal_net_profit}
              currency={currency}
              className="mt-1 text-base font-bold text-emerald-700"
            />
          </div>

          <div className="rounded-lg bg-white/80 p-3">
            <p className="text-[11px] text-muted-foreground">
              {t("workbench.or.optimalUplift")}
            </p>
            <span
              dir="ltr"
              className="bidi-isolate mt-1 inline-block font-mono text-base font-bold text-brand-blue"
            >
              +{optimize.objective_uplift_pct}%
            </span>
          </div>
        </div>

        <div className="space-y-1.5 rounded-lg bg-white/80 p-3 text-xs">
          <p className="inline-flex items-center gap-1.5 font-semibold text-foreground">
            <Gauge className="size-3.5 text-brand-blue" />
            <span>
              {t("workbench.or.bindingConstraint")}:{" "}
              {optimize.binding_constraint[locale]}
            </span>
          </p>
          <p className="leading-relaxed text-muted-foreground">
            {optimize.shadow_price_insight[locale]}
          </p>
        </div>

        {optimize.relaxation_guidance && (
          <div className="rounded-lg border border-amber-300 bg-white/90 p-3 text-xs text-amber-950">
            <span className="font-semibold">
              {t("workbench.or.relaxationTitle")}:{" "}
            </span>
            <span>{optimize.relaxation_guidance[locale]}</span>
          </div>
        )}
      </div>

      {/* Scenario Comparison BarChart */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
          <CardTitle className="text-sm">
            {t("workbench.charts.scenarioComparison")}
          </CardTitle>
          <ProvenanceBadge type="optimized" />
        </CardHeader>
        <CardContent className="min-w-0">
          <div className="h-52 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={scenarioComparisonData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v: number) =>
                    formatCurrency(v, currency, locale)
                  }
                />
                <Tooltip
                  formatter={(val) =>
                    formatCurrency(Number(val), currency, locale)
                  }
                />
                <Bar
                  dataKey="netProfit"
                  name={t("workbench.kpis.netProfit")}
                  fill={CHART_COLORS.optimal}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
