import { useState } from "react";
import { BookmarkPlus, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ScenarioPresetId } from "@/api/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CurrencyAmount } from "@/design-system/components/CurrencyAmount";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/stores/uiStore";
import { useWorkbenchStore } from "@/stores/workbenchStore";

const PRESETS: ScenarioPresetId[] = ["pessimistic", "base", "optimistic"];

export function WhatIfScenariosSection() {
  const { t } = useTranslation();
  const currency = useUiStore((s) => s.currency);

  const inputs = useWorkbenchStore((s) => s.inputs);
  const compute = useWorkbenchStore((s) => s.computeResult);
  const optimize = useWorkbenchStore((s) => s.optimizeResult);
  const savedScenarios = useWorkbenchStore((s) => s.savedScenarios);
  const applyPreset = useWorkbenchStore((s) => s.applyPreset);
  const resetScenario = useWorkbenchStore((s) => s.resetScenario);
  const saveScenario = useWorkbenchStore((s) => s.saveScenario);
  const loadScenario = useWorkbenchStore((s) => s.loadScenario);
  const deleteScenario = useWorkbenchStore((s) => s.deleteScenario);

  const [scenarioName, setScenarioName] = useState("");

  const handleSave = () => {
    if (!scenarioName.trim()) return;
    saveScenario(scenarioName);
    setScenarioName("");
  };

  return (
    <div className="space-y-4 text-start">
      {/* Preset Switcher + Comparison Table */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
          <div className="space-y-0.5">
            <CardTitle className="text-sm">
              {t("workbench.scenarios.title")}
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              {t("workbench.scenarios.subtitle")}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => resetScenario(currency)}
            className="gap-1.5"
          >
            <RotateCcw className="size-3.5" />
            <span>{t("workbench.scenarios.reset")}</span>
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {PRESETS.map((preset) => {
              const active = inputs.preset === preset;
              const isRecommended = optimize.recommended_scenario === preset;
              const data = compute.scenarios[preset];

              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyPreset(preset, currency)}
                  className={cn(
                    "space-y-2 rounded-xl border p-3.5 text-start transition-all cursor-pointer",
                    active
                      ? "border-brand-blue bg-accent/50 ring-2 ring-brand-blue/20"
                      : "border-border bg-card hover:bg-secondary/50",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-xs font-semibold text-foreground">
                      {t(`workbench.presets.${preset}`)}
                    </span>
                    {isRecommended && (
                      <Badge
                        variant="accent"
                        className="shrink-0 gap-1 whitespace-nowrap px-2 text-[10px]"
                      >
                        <Sparkles className="size-2.5" />
                        <span>{t("workbench.or.recommendedTag")}</span>
                      </Badge>
                    )}
                  </div>

                  <div className="text-lg font-bold text-foreground">
                    <CurrencyAmount
                      value={data.net_profit}
                      currency={currency}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>
                      {t("workbench.kpis.profitMargin")}:{" "}
                      <CurrencyAmount
                        value={data.profit_margin}
                        kind="percent"
                      />
                    </span>
                    <span className="font-mono" dir="ltr">
                      ROAS {data.roas}x
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Side-by-Side Comparison Table */}
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full border-collapse text-xs">
              <thead className="bg-secondary/70 text-muted-foreground">
                <tr>
                  <th className="border-b px-3 py-2 text-start font-semibold">
                    {t("workbench.scenarios.metricCol")}
                  </th>
                  {PRESETS.map((preset) => (
                    <th
                      key={preset}
                      className="border-b px-3 py-2 text-start font-semibold"
                    >
                      {t(`workbench.presets.${preset}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border-b px-3 py-2 font-medium">
                    {t("workbench.kpis.revenue")}
                  </td>
                  {PRESETS.map((p) => (
                    <td key={p} className="border-b px-3 py-2">
                      <CurrencyAmount
                        value={compute.scenarios[p].revenue}
                        currency={currency}
                      />
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="border-b px-3 py-2 font-medium">
                    {t("workbench.kpis.expenses")}
                  </td>
                  {PRESETS.map((p) => (
                    <td key={p} className="border-b px-3 py-2">
                      <CurrencyAmount
                        value={compute.scenarios[p].expenses}
                        currency={currency}
                      />
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-3 py-2 font-semibold">
                    {t("workbench.kpis.netProfit")}
                  </td>
                  {PRESETS.map((p) => (
                    <td key={p} className="px-3 py-2 font-semibold text-emerald-700">
                      <CurrencyAmount
                        value={compute.scenarios[p].net_profit}
                        currency={currency}
                      />
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Save & Load Local Scenario Configurations */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">
            {t("workbench.scenarios.savedTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              dir="auto"
              value={scenarioName}
              onChange={(e) => setScenarioName(e.target.value)}
              placeholder={t("workbench.scenarios.namePlaceholder")}
              className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <Button
              type="button"
              size="sm"
              disabled={!scenarioName.trim()}
              onClick={handleSave}
              className="gap-1.5"
            >
              <BookmarkPlus className="size-3.5" />
              <span>{t("workbench.scenarios.saveButton")}</span>
            </Button>
          </div>

          {savedScenarios.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t("workbench.scenarios.emptySaved")}
            </p>
          ) : (
            <div className="space-y-2">
              {savedScenarios.map((scn) => (
                <div
                  key={scn.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-slate-50/70 px-3 py-2"
                >
                  <div className="min-w-0 text-start">
                    <p className="truncate text-xs font-semibold text-foreground">
                      {scn.name}
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {t(`workbench.presets.${scn.inputs.preset}`)} ·{" "}
                      <CurrencyAmount
                        value={scn.inputs.total_budget}
                        currency={currency}
                      />{" "}
                      · COD {scn.inputs.cod_return_rate_pct}%
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => loadScenario(scn.id, currency)}
                      className="h-7 text-xs"
                    >
                      {t("workbench.scenarios.loadButton")}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => deleteScenario(scn.id)}
                      aria-label={t("workbench.scenarios.deleteButton")}
                      className="size-7 text-muted-foreground hover:text-rose-600"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
