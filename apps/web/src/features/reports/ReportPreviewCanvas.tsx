import { ShieldCheck, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ProvenanceType, ScenarioPresetId } from "@/api/contracts";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ProvenanceBadge } from "@/design-system/components/ProvenanceBadge";
import { formatCurrency, formatPercent } from "@/i18n/formatters";
import { useActionPlanStore } from "@/stores/actionPlanStore";
import { useProfileStore } from "@/stores/profileStore";
import { useReportsStore } from "@/stores/reportsStore";
import { useUiStore } from "@/stores/uiStore";
import { useWorkbenchStore } from "@/stores/workbenchStore";

const PRESETS: ScenarioPresetId[] = ["pessimistic", "base", "optimistic"];
const ALL_PROVENANCE: ProvenanceType[] = [
  "user_data",
  "sourced",
  "computed",
  "optimized",
  "estimated",
];

export function ReportPreviewCanvas() {
  const { i18n } = useTranslation();
  const reportLocale = useReportsStore((s) => s.reportLocale);
  const selectedSections = useReportsStore((s) => s.selectedSections);
  const currency = useUiStore((s) => s.currency);

  const profile = useProfileStore((s) => s.profile);
  const compute = useWorkbenchStore((s) => s.computeResult);
  const optimize = useWorkbenchStore((s) => s.optimizeResult);
  const plan = useActionPlanStore((s) => s.plan);

  // Use fixed translator for the chosen report export locale (EN LTR or AR RTL)
  const tr = i18n.getFixedT(reportLocale);
  const dir = reportLocale === "ar" ? "rtl" : "ltr";

  const has = (key: (typeof selectedSections)[number]) =>
    selectedSections.includes(key);

  const dateLabel = new Intl.DateTimeFormat(
    reportLocale === "ar" ? "ar-EG-u-nu-latn" : "en-US",
    { dateStyle: "long" },
  ).format(new Date());

  return (
    <div
      dir={dir}
      lang={reportLocale}
      className="mx-auto overflow-hidden rounded-xl border bg-white text-start text-slate-900 shadow-sm"
    >
      {/* Print-Grade Executive Banner */}
      <div className="bg-brand-navy px-6 py-5 text-white">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="size-4 text-sky-300" />
              <span className="text-xs font-semibold uppercase tracking-wider text-sky-200">
                {tr("reports.preview.brandHeader")}
              </span>
            </div>
            <h3 className="text-lg font-bold tracking-tight sm:text-xl">
              {profile.overview.name}
            </h3>
            <p className="text-xs text-slate-300">
              {profile.overview.location} ·{" "}
              {tr(`profile.overview.industries.${profile.overview.industry}`, {
                defaultValue: profile.overview.industry,
              })}{" "}
              · {dateLabel}
            </p>
          </div>

          <Badge
            variant="outline"
            className="gap-1.5 border-emerald-400/40 bg-emerald-500/15 text-emerald-100"
          >
            <ShieldCheck className="size-3.5" />
            <span>{tr("reports.preview.verifiedSeal")}</span>
          </Badge>
        </div>
      </div>

      {/* Document Body */}
      <div className="space-y-6 p-5 sm:p-6">
        {/* 1. Executive Summary */}
        {has("executive_summary") && (
          <section className="space-y-2.5">
            <h4 className="text-sm font-bold text-brand-navy">
              1. {tr("reports.sections.executive_summary")}
            </h4>
            <p className="text-xs leading-relaxed text-slate-700 sm:text-sm">
              {profile.overview.description}
            </p>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-lg border bg-slate-50 p-2.5">
                <p className="text-[11px] text-slate-500">
                  {tr("workbench.kpis.revenue")}
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold tabular-nums" dir="ltr">
                  {formatCurrency(
                    compute.kpis.monthly_revenue,
                    currency,
                    reportLocale,
                  )}
                </p>
              </div>
              <div className="rounded-lg border bg-slate-50 p-2.5">
                <p className="text-[11px] text-slate-500">
                  {tr("workbench.kpis.netProfit")}
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold text-emerald-700 tabular-nums" dir="ltr">
                  {formatCurrency(
                    compute.kpis.net_profit,
                    currency,
                    reportLocale,
                  )}
                </p>
              </div>
              <div className="rounded-lg border bg-slate-50 p-2.5">
                <p className="text-[11px] text-slate-500">
                  {tr("workbench.kpis.profitMargin")}
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold tabular-nums" dir="ltr">
                  {formatPercent(compute.kpis.profit_margin, reportLocale)}
                </p>
              </div>
              <div className="rounded-lg border bg-emerald-50/70 p-2.5">
                <p className="text-[11px] text-emerald-800">
                  {tr("workbench.or.optimalUplift")}
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold text-emerald-700 tabular-nums" dir="ltr">
                  +{optimize.objective_uplift_pct}%
                </p>
              </div>
            </div>
          </section>
        )}

        {/* 2. 3-Scenario Financial Table */}
        {has("financial_scenarios") && (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-brand-navy">
                2. {tr("reports.sections.financial_scenarios")}
              </h4>
              <ProvenanceBadge type="computed" />
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full border-collapse text-xs">
                <thead className="bg-slate-100 text-slate-600">
                  <tr>
                    <th className="border-b px-3 py-2 text-start font-semibold">
                      {tr("workbench.scenarios.metricCol")}
                    </th>
                    {PRESETS.map((p) => (
                      <th
                        key={p}
                        className="border-b px-3 py-2 text-start font-semibold"
                      >
                        {tr(`workbench.presets.${p}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="border-b px-3 py-2 font-medium">
                      {tr("workbench.kpis.revenue")}
                    </td>
                    {PRESETS.map((p) => (
                      <td
                        key={p}
                        className="border-b px-3 py-2 font-mono tabular-nums"
                        dir="ltr"
                      >
                        {formatCurrency(
                          compute.scenarios[p].revenue,
                          currency,
                          reportLocale,
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="border-b px-3 py-2 font-medium">
                      {tr("workbench.kpis.expenses")}
                    </td>
                    {PRESETS.map((p) => (
                      <td
                        key={p}
                        className="border-b px-3 py-2 font-mono tabular-nums"
                        dir="ltr"
                      >
                        {formatCurrency(
                          compute.scenarios[p].expenses,
                          currency,
                          reportLocale,
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr className="bg-slate-50/60 font-semibold">
                    <td className="px-3 py-2">{tr("workbench.kpis.netProfit")}</td>
                    {PRESETS.map((p) => (
                      <td
                        key={p}
                        className="px-3 py-2 font-mono text-emerald-700 tabular-nums"
                        dir="ltr"
                      >
                        {formatCurrency(
                          compute.scenarios[p].net_profit,
                          currency,
                          reportLocale,
                        )}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* 3. OR Optimal Allocation */}
        {has("or_optimization") && (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-brand-navy">
                3. {tr("reports.sections.or_optimization")}
              </h4>
              <ProvenanceBadge type="optimized" />
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full border-collapse text-xs">
                <thead className="bg-slate-100 text-slate-600">
                  <tr>
                    <th className="border-b px-3 py-2 text-start font-semibold">
                      {tr("reports.preview.channelCol")}
                    </th>
                    <th className="border-b px-3 py-2 text-start font-semibold">
                      {tr("simulator.currentLabel")}
                    </th>
                    <th className="border-b px-3 py-2 text-start font-semibold">
                      {tr("simulator.optimalLabel")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {optimize.allocations.map((row) => (
                    <tr key={row.channel}>
                      <td className="border-b px-3 py-2 font-medium">
                        {tr(`workbench.channels.${row.channel}`)}
                      </td>
                      <td
                        className="border-b px-3 py-2 font-mono tabular-nums"
                        dir="ltr"
                      >
                        {formatCurrency(row.current, currency, reportLocale)}
                      </td>
                      <td
                        className="border-b px-3 py-2 font-mono font-semibold text-emerald-700 tabular-nums"
                        dir="ltr"
                      >
                        {formatCurrency(row.optimal, currency, reportLocale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="rounded-lg border border-blue-200 bg-accent/50 p-3 text-xs text-slate-700">
              <p className="font-semibold text-brand-navy">
                {tr("workbench.or.bindingConstraint")}:{" "}
                {optimize.binding_constraint[reportLocale]}
              </p>
              <p className="mt-1">{optimize.shadow_price_insight[reportLocale]}</p>
            </div>
          </section>
        )}

        {/* 4. Three-Step Action Plan */}
        {has("action_plan") && (
          <section className="space-y-2.5">
            <h4 className="text-sm font-bold text-brand-navy">
              4. {tr("reports.sections.action_plan")}
            </h4>
            <div className="space-y-2">
              {plan.steps.map((step) => (
                <div
                  key={step.step_id}
                  className="flex items-start gap-3 rounded-lg border bg-slate-50/70 p-3"
                >
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-brand-navy font-mono text-xs font-bold text-white">
                    0{step.order}
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-xs font-semibold text-slate-900">
                      {step.title[reportLocale]}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      {step.expected_impact[reportLocale]}
                    </p>
                  </div>
                  <Badge variant="secondary" className="shrink-0 text-[10px]">
                    {tr(`plan.statuses.${step.status}`)}
                  </Badge>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 5. Provenance Footnotes */}
        {has("provenance_footnotes") && (
          <>
            <Separator />
            <footer className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {tr("reports.sections.provenance_footnotes")}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {ALL_PROVENANCE.map((p) => (
                  <ProvenanceBadge key={p} type={p} />
                ))}
              </div>
              <p className="text-[11px] text-slate-500">
                {tr("reports.preview.footerDisclaimer")}
              </p>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
