import { useState } from "react";
import {
  CalendarCheck2,
  Check,
  Plus,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SupportedLocale } from "@/api/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CurrencyAmount } from "@/design-system/components/CurrencyAmount";
import { ProvenanceBadge } from "@/design-system/components/ProvenanceBadge";
import { CHART_COLORS } from "@/design-system/tokens";
import { formatCurrency } from "@/i18n/formatters";
import { useActionPlanStore } from "@/stores/actionPlanStore";
import { useTrackingStore } from "@/stores/trackingStore";
import { useUiStore } from "@/stores/uiStore";
import { trackEvent } from "@/telemetry/telemetryClient";

export function WeeklyTrackingSection() {
  const { t, i18n } = useTranslation();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";
  const currency = useUiStore((s) => s.currency);

  const checkIns = useTrackingStore((s) => s.checkIns);
  const addCheckIn = useTrackingStore((s) => s.addCheckIn);
  const completedSteps = useActionPlanStore(
    (s) => s.plan.steps.filter((st) => st.status === "completed").length,
  );

  const [showForm, setShowForm] = useState(false);
  const [weekLabel, setWeekLabel] = useState(`W${checkIns.length + 1}`);
  const [actualRevenue, setActualRevenue] = useState("13400");
  const [actualProfit, setActualProfit] = useState("2780");
  const [codReturnPct, setCodReturnPct] = useState("15.5");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  const latest = checkIns[checkIns.length - 1];

  const handleOpenForm = () => {
    setWeekLabel(`W${checkIns.length + 1}`);
    setError(null);
    setShowForm(true);
  };

  const handleSubmit = () => {
    const rev = Number(actualRevenue);
    const prof = Number(actualProfit);
    const cod = Number(codReturnPct);
    if (
      !Number.isFinite(rev) ||
      rev < 0 ||
      !Number.isFinite(prof) ||
      !Number.isFinite(cod) ||
      cod < 0 ||
      cod > 100
    ) {
      setError(t("onboarding.validationError"));
      return;
    }

    addCheckIn({
      week_label: weekLabel,
      actual_revenue: rev,
      actual_net_profit: prof,
      actual_cod_return_rate_pct: cod,
      completed_steps_count: completedSteps,
      notes,
    });
    trackEvent({
      name: "weekly_checkin_logged",
      properties: { locale },
    });
    setNotes("");
    setShowForm(false);
  };

  const codChartData = checkIns.map((c) => ({
    week: c.week_label,
    codPct: Number((c.actual_cod_return_rate * 100).toFixed(1)),
  }));

  return (
    <div className="space-y-4 text-start">
      {/* Top KPI Cards */}
      {latest && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-4">
          <Card>
            <CardContent className="space-y-1.5 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  {t("tracking.kpis.latestRevenue")}
                </span>
                <ProvenanceBadge type="user_data" />
              </div>
              <CurrencyAmount
                value={latest.actual_revenue}
                currency={currency}
                className="text-xl font-bold text-foreground"
              />
              <p className="text-[11px] text-muted-foreground">
                {t("tracking.expectedShort")}:{" "}
                <CurrencyAmount
                  value={latest.expected_revenue}
                  currency={currency}
                />
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-1.5 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  {t("tracking.kpis.latestProfit")}
                </span>
                <ProvenanceBadge type="computed" />
              </div>
              <CurrencyAmount
                value={latest.actual_net_profit}
                currency={currency}
                className="text-xl font-bold text-emerald-700"
              />
              <p className="text-[11px] text-muted-foreground">
                {t("tracking.expectedShort")}:{" "}
                <CurrencyAmount
                  value={latest.expected_net_profit}
                  currency={currency}
                />
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-1.5 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  {t("tracking.kpis.latestCod")}
                </span>
                <ProvenanceBadge type="user_data" />
              </div>
              <CurrencyAmount
                value={latest.actual_cod_return_rate}
                kind="percent"
                className="text-xl font-bold text-brand-blue"
              />
              <p className="inline-flex items-center gap-1 text-[11px] text-emerald-700">
                <TrendingDown className="size-3" />
                <span>{t("tracking.kpis.codImproving")}</span>
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-1.5 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  {t("tracking.kpis.weeksLogged")}
                </span>
                <CalendarCheck2 className="size-4 text-brand-blue" />
              </div>
              <p className="font-mono text-xl font-bold tabular-nums" dir="ltr">
                {checkIns.length}
              </p>
              <Button
                type="button"
                size="sm"
                onClick={handleOpenForm}
                className="mt-1 h-7 w-full gap-1 text-xs"
              >
                <Plus className="size-3.5" />
                <span>{t("tracking.actions.logCheckIn")}</span>
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Inline Log Weekly Check-In Form */}
      {showForm && (
        <Card className="border-brand-blue/30 bg-accent/20">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">
              {t("tracking.form.title")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 text-xs font-medium">
                <span>{t("tracking.form.weekLabel")}</span>
                <input
                  type="text"
                  value={weekLabel}
                  onChange={(e) => setWeekLabel(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>

              <label className="space-y-1 text-xs font-medium">
                <span>{t("tracking.form.actualRevenue")}</span>
                <input
                  type="number"
                  min="0"
                  dir="ltr"
                  value={actualRevenue}
                  onChange={(e) => setActualRevenue(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-card px-3 font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>

              <label className="space-y-1 text-xs font-medium">
                <span>{t("tracking.form.actualProfit")}</span>
                <input
                  type="number"
                  dir="ltr"
                  value={actualProfit}
                  onChange={(e) => setActualProfit(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-card px-3 font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>

              <label className="space-y-1 text-xs font-medium">
                <span>{t("tracking.form.codReturnPct")}</span>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  dir="ltr"
                  value={codReturnPct}
                  onChange={(e) => setCodReturnPct(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-card px-3 font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs font-medium">
              <span>{t("tracking.form.notes")}</span>
              <input
                type="text"
                dir="auto"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t("tracking.form.notesPlaceholder")}
                className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </label>

            {error && <p className="text-xs text-rose-600">{error}</p>}

            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowForm(false)}
                className="gap-1.5"
              >
                <X className="size-3.5" />
                <span>{t("profile.actions.cancel")}</span>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleSubmit}
                className="gap-1.5"
              >
                <Check className="size-3.5" />
                <span>{t("tracking.form.saveCheckIn")}</span>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="inline-flex items-center gap-1.5 text-sm">
              <TrendingUp className="size-4 text-brand-blue" />
              <span>{t("tracking.charts.expectedVsActual")}</span>
            </CardTitle>
            <ProvenanceBadge type="user_data" />
          </CardHeader>
          <CardContent className="min-w-0">
            <div className="h-52 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={checkIns}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="week_label" tick={{ fontSize: 12 }} />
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
                    dataKey="expected_revenue"
                    name={t("tracking.expectedShort")}
                    fill={CHART_COLORS.current}
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="actual_revenue"
                    name={t("tracking.actualShort")}
                    fill={CHART_COLORS.optimal}
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="text-sm">
              {t("tracking.charts.codTrend")}
            </CardTitle>
            <ProvenanceBadge type="user_data" />
          </CardHeader>
          <CardContent className="min-w-0">
            <div className="h-52 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={codChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="week" tick={{ fontSize: 12 }} />
                  <YAxis
                    tick={{ fontSize: 11 }}
                    tickFormatter={(v: number) => `${v}%`}
                  />
                  <Tooltip formatter={(val) => `${val}%`} />
                  <Line
                    type="monotone"
                    dataKey="codPct"
                    name={t("workbench.economics.codReturn")}
                    stroke={CHART_COLORS.base}
                    strokeWidth={2.5}
                    dot={{ r: 4 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Business Evolution Timeline */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">
            {t("tracking.timeline.title")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {[...checkIns].reverse().map((entry) => {
            const beatTarget = entry.actual_revenue >= entry.expected_revenue;
            return (
              <div
                key={entry.checkin_id}
                className="flex flex-col gap-2 rounded-lg border bg-slate-50/70 p-3.5 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="flex items-start gap-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-navy font-mono text-xs font-bold text-white">
                    {entry.week_label}
                  </span>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-muted-foreground">
                        {entry.date}
                      </span>
                      <Badge
                        variant="outline"
                        className={
                          beatTarget
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-amber-200 bg-amber-50 text-amber-800"
                        }
                      >
                        {beatTarget
                          ? t("tracking.timeline.aboveTarget")
                          : t("tracking.timeline.belowTarget")}
                      </Badge>
                      <Badge variant="secondary" className="text-[11px]">
                        {t("tracking.timeline.stepsDone", {
                          count: entry.completed_steps_count,
                        })}
                      </Badge>
                    </div>
                    {entry.notes && (
                      <p dir="auto" className="text-xs text-foreground/90">
                        {entry.notes}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap gap-3 text-xs sm:text-end">
                  <div>
                    <p className="text-[11px] text-muted-foreground">
                      {t("tracking.actualShort")}
                    </p>
                    <CurrencyAmount
                      value={entry.actual_revenue}
                      currency={currency}
                      className="font-semibold text-foreground"
                    />
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground">
                      {t("workbench.kpis.netProfit")}
                    </p>
                    <CurrencyAmount
                      value={entry.actual_net_profit}
                      currency={currency}
                      className="font-semibold text-emerald-700"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
