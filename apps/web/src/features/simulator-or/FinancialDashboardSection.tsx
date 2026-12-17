import { BarChart3, Receipt, TrendingUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SupportedLocale } from "@/api/contracts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CurrencyAmount } from "@/design-system/components/CurrencyAmount";
import { ProvenanceBadge } from "@/design-system/components/ProvenanceBadge";
import { CHART_COLORS } from "@/design-system/tokens";
import { formatCurrency } from "@/i18n/formatters";
import { useUiStore } from "@/stores/uiStore";
import { useWorkbenchStore } from "@/stores/workbenchStore";

export function FinancialDashboardSection() {
  const { t, i18n } = useTranslation();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";
  const currency = useUiStore((s) => s.currency);
  const compute = useWorkbenchStore((s) => s.computeResult);

  const kpiCards = [
    {
      key: "revenue",
      label: t("workbench.kpis.revenue"),
      value: compute.kpis.monthly_revenue,
      kind: "currency" as const,
      accent: "text-foreground",
    },
    {
      key: "expenses",
      label: t("workbench.kpis.expenses"),
      value: compute.kpis.monthly_expenses,
      kind: "currency" as const,
      accent: "text-slate-700",
    },
    {
      key: "netProfit",
      label: t("workbench.kpis.netProfit"),
      value: compute.kpis.net_profit,
      kind: "currency" as const,
      accent:
        compute.kpis.net_profit >= 0 ? "text-emerald-700" : "text-rose-600",
    },
    {
      key: "profitMargin",
      label: t("workbench.kpis.profitMargin"),
      value: compute.kpis.profit_margin,
      kind: "percent" as const,
      accent: "text-brand-blue",
    },
  ];

  const expenseChartData = compute.expense_breakdown.map((item) => ({
    name: t(`workbench.expenses.${item.key}`),
    amount: item.amount,
  }));

  const econ = compute.order_economics;
  const orderEconomicsItems = [
    {
      key: "aov",
      label: t("workbench.economics.aov"),
      value: econ.aov,
      kind: "currency" as const,
    },
    {
      key: "cac",
      label: t("workbench.economics.cac"),
      value: econ.cac,
      kind: "currency" as const,
    },
    {
      key: "codReturn",
      label: t("workbench.economics.codReturn"),
      value: econ.cod_return_rate,
      kind: "percent" as const,
    },
    {
      key: "costPerOrder",
      label: t("workbench.economics.costPerOrder"),
      value: econ.cost_per_order,
      kind: "currency" as const,
    },
    {
      key: "contributionMargin",
      label: t("workbench.economics.contributionMargin"),
      value: econ.contribution_margin,
      kind: "currency" as const,
    },
    {
      key: "breakevenCpa",
      label: t("workbench.economics.breakevenCpa"),
      value: econ.breakeven_cpa,
      kind: "currency" as const,
    },
    {
      key: "breakevenRoas",
      label: t("workbench.economics.breakevenRoas"),
      value: econ.breakeven_roas,
      kind: "number" as const,
      suffix: "x",
    },
  ];

  return (
    <div className="space-y-4 text-start">
      {/* Top 4 Financial KPIs */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-4">
        {kpiCards.map((kpi) => (
          <Card key={kpi.key}>
            <CardContent className="space-y-2 p-4">
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  {kpi.label}
                </span>
                <ProvenanceBadge
                  type={compute.provenance_type}
                  asOf={compute.as_of}
                />
              </div>
              <div className={`text-xl font-bold tracking-tight ${kpi.accent}`}>
                <CurrencyAmount
                  value={kpi.value}
                  kind={kpi.kind}
                  currency={currency}
                />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Charts Row: Revenue vs Expenses + Profitability Trend */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="inline-flex items-center gap-1.5 text-sm">
              <BarChart3 className="size-4 text-brand-blue" />
              <span>{t("workbench.charts.revenueVsExpenses")}</span>
            </CardTitle>
            <ProvenanceBadge type="computed" />
          </CardHeader>
          <CardContent className="min-w-0">
            <div className="h-52 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={compute.monthly_trend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="period" tick={{ fontSize: 12 }} />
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
                    dataKey="revenue"
                    name={t("workbench.kpis.revenue")}
                    fill={CHART_COLORS.base}
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="expenses"
                    name={t("workbench.kpis.expenses")}
                    fill={CHART_COLORS.current}
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="inline-flex items-center gap-1.5 text-sm">
              <TrendingUp className="size-4 text-emerald-600" />
              <span>{t("workbench.charts.profitabilityTrend")}</span>
            </CardTitle>
            <ProvenanceBadge type="computed" />
          </CardHeader>
          <CardContent className="min-w-0">
            <div className="h-52 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={compute.monthly_trend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="period" tick={{ fontSize: 12 }} />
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
                  <Area
                    type="monotone"
                    dataKey="net_profit"
                    name={t("workbench.kpis.netProfit")}
                    stroke={CHART_COLORS.optimal}
                    fill="#d1fae5"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Expense Breakdown + Order Economics */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">
              {t("workbench.charts.expenseBreakdown")}
            </CardTitle>
          </CardHeader>
          <CardContent className="min-w-0">
            <div className="h-48 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={expenseChartData} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    type="number"
                    tick={{ fontSize: 11 }}
                    tickFormatter={(v: number) =>
                      formatCurrency(v, currency, locale)
                    }
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={105}
                    tick={{ fontSize: 11 }}
                  />
                  <Tooltip
                    formatter={(val) =>
                      formatCurrency(Number(val), currency, locale)
                    }
                  />
                  <Bar
                    dataKey="amount"
                    name={t("workbench.kpis.expenses")}
                    fill={CHART_COLORS.base}
                    radius={[0, 4, 4, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="inline-flex items-center gap-1.5 text-sm">
              <Receipt className="size-4 text-brand-blue" />
              <span>{t("workbench.economics.title")}</span>
            </CardTitle>
            <ProvenanceBadge type="computed" />
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {orderEconomicsItems.map((item) => (
                <div
                  key={item.key}
                  className="rounded-lg border bg-slate-50/70 p-2.5"
                >
                  <p className="text-[11px] text-muted-foreground">
                    {item.label}
                  </p>
                  <div className="mt-1 text-sm font-semibold text-foreground">
                    <CurrencyAmount
                      value={item.value}
                      kind={item.kind}
                      currency={currency}
                    />
                    {item.suffix && (
                      <span className="font-mono text-xs">{item.suffix}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
