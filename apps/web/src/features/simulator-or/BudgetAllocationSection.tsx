import { AlertTriangle, CheckCircle2, Sparkles } from "lucide-react";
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
import type { ChannelKey, SupportedLocale } from "@/api/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CurrencyAmount } from "@/design-system/components/CurrencyAmount";
import { ProvenanceBadge } from "@/design-system/components/ProvenanceBadge";
import { CHART_COLORS } from "@/design-system/tokens";
import { formatCurrency } from "@/i18n/formatters";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/stores/uiStore";
import { useWorkbenchStore } from "@/stores/workbenchStore";
import { trackEvent } from "@/telemetry/telemetryClient";

const CHANNELS: ChannelKey[] = ["meta", "retarget", "whatsapp", "google"];

export function BudgetAllocationSection() {
  const { t, i18n } = useTranslation();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";
  const currency = useUiStore((s) => s.currency);

  const selectedModel = useWorkbenchStore((s) => s.selectedModel);
  const inputs = useWorkbenchStore((s) => s.inputs);
  const optimize = useWorkbenchStore((s) => s.optimizeResult);
  const updateInputs = useWorkbenchStore((s) => s.updateInputs);
  const updateChannelAmount = useWorkbenchStore((s) => s.updateChannelAmount);
  const applyOptimalSplit = useWorkbenchStore((s) => s.applyOptimalSplit);

  const totalAllocated = CHANNELS.reduce(
    (acc, key) => acc + inputs.channels[key],
    0,
  );
  const remaining = inputs.total_budget - totalAllocated;
  const isOverBudget = remaining < 0;
  const utilizationPct = Math.min(
    100,
    Math.round((totalAllocated / Math.max(inputs.total_budget, 1)) * 100),
  );

  const chartData = optimize.allocations.map((item) => ({
    channel: t(`workbench.channels.${item.channel}`),
    current: item.current,
    optimal: item.optimal,
  }));

  return (
    <div className="space-y-4 text-start">
      {/* Total Budget & Constraint Banner */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
          <div className="space-y-0.5">
            <CardTitle className="text-sm">
              {t("workbench.budget.title")}
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              {t("workbench.budget.subtitle")}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              applyOptimalSplit(currency);
              trackEvent({
                name: "or_optimal_applied",
                properties: { model_id: selectedModel, locale },
              });
            }}
            className="gap-1.5"
          >
            <Sparkles className="size-3.5" />
            <span>{t("workbench.budget.applyOptimal")}</span>
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="space-y-2 rounded-lg border bg-slate-50/80 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                {t("workbench.budget.totalAvailable")}
              </span>
              <CurrencyAmount
                value={inputs.total_budget}
                currency={currency}
                className="text-base font-bold text-foreground"
              />
            </div>
            <input
              type="range"
              min={1000}
              max={10000}
              step={100}
              value={inputs.total_budget}
              aria-label={t("workbench.budget.totalAvailable")}
              onChange={(e) =>
                updateInputs(
                  { total_budget: Number(e.target.value) },
                  currency,
                )
              }
              className="w-full accent-brand-blue cursor-pointer"
            />
          </div>

          {/* Channel Sliders */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {CHANNELS.map((channel) => {
              const optimalItem = optimize.allocations.find(
                (a) => a.channel === channel,
              );
              return (
                <div
                  key={channel}
                  className="space-y-2 rounded-lg border bg-card p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-foreground">
                      {t(`workbench.channels.${channel}`)}
                    </span>
                    <CurrencyAmount
                      value={inputs.channels[channel]}
                      currency={currency}
                      className="text-sm font-semibold text-foreground"
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(4000, inputs.total_budget)}
                    step={50}
                    value={inputs.channels[channel]}
                    aria-label={t(`workbench.channels.${channel}`)}
                    onChange={(e) =>
                      updateChannelAmount(
                        channel,
                        Number(e.target.value),
                        currency,
                      )
                    }
                    className="w-full accent-brand-navy cursor-pointer"
                  />
                  {optimalItem && (
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>{t("workbench.budget.orSuggested")}</span>
                      <CurrencyAmount
                        value={optimalItem.optimal}
                        currency={currency}
                        className="font-semibold text-emerald-700"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Budget Constraint Status Indicator */}
          <div
            className={cn(
              "space-y-2 rounded-lg border p-3",
              isOverBudget
                ? "border-rose-200 bg-rose-50/70"
                : "border-emerald-200 bg-emerald-50/60",
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                {isOverBudget ? (
                  <AlertTriangle className="size-3.5 text-rose-600" />
                ) : (
                  <CheckCircle2 className="size-3.5 text-emerald-600" />
                )}
                <span>
                  {isOverBudget
                    ? t("workbench.budget.overBudget")
                    : t("workbench.budget.withinBudget")}
                </span>
              </span>
              <span className="font-mono tabular-nums" dir="ltr">
                {formatCurrency(totalAllocated, currency, locale)} /{" "}
                {formatCurrency(inputs.total_budget, currency, locale)}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/80">
              <div
                className={cn(
                  "h-full rounded-full transition-all",
                  isOverBudget ? "bg-rose-600" : "bg-emerald-600",
                )}
                style={{ width: `${utilizationPct}%` }}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Current vs OR Optimal Allocation Chart */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
          <CardTitle className="text-sm">
            {t("workbench.charts.budgetAllocation")}
          </CardTitle>
          <div className="flex items-center gap-2">
            <Badge variant="accent">
              +{optimize.objective_uplift_pct}% {t("workbench.or.upliftShort")}
            </Badge>
            <ProvenanceBadge type="optimized" />
          </div>
        </CardHeader>
        <CardContent className="min-w-0">
          <div className="h-56 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="channel" tick={{ fontSize: 12 }} />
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
                  dataKey="current"
                  name={t("simulator.currentLabel")}
                  fill={CHART_COLORS.current}
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="optimal"
                  name={t("simulator.optimalLabel")}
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
