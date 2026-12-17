import { useEffect } from "react";
import {
  BarChart3,
  Cpu,
  GitCompareArrows,
  PieChart,
  RotateCcw,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BudgetAllocationSection } from "@/features/simulator-or/BudgetAllocationSection";
import { FinancialDashboardSection } from "@/features/simulator-or/FinancialDashboardSection";
import { OrWorkbenchSection } from "@/features/simulator-or/OrWorkbenchSection";
import { WhatIfScenariosSection } from "@/features/simulator-or/WhatIfScenariosSection";
import { useUiStore } from "@/stores/uiStore";
import {
  useWorkbenchStore,
  type WorkbenchSubSection,
} from "@/stores/workbenchStore";

const SECTIONS: Array<{
  id: WorkbenchSubSection;
  icon: typeof BarChart3;
}> = [
  { id: "dashboard", icon: BarChart3 },
  { id: "budget", icon: PieChart },
  { id: "or_workbench", icon: Cpu },
  { id: "scenarios", icon: GitCompareArrows },
];

export function FinancialOrWorkbench() {
  const { t } = useTranslation();
  const currency = useUiStore((s) => s.currency);
  const activeSection = useWorkbenchStore((s) => s.activeSection);
  const setActiveSection = useWorkbenchStore((s) => s.setActiveSection);
  const resetScenario = useWorkbenchStore((s) => s.resetScenario);
  const syncCurrency = useWorkbenchStore((s) => s.syncCurrency);

  useEffect(() => {
    syncCurrency(currency);
  }, [currency, syncCurrency]);

  return (
    <div className="space-y-5 text-start">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              {t("simulator.title")}
            </h2>
            <Badge variant="secondary">{t("workbench.adapterBadge")}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {t("simulator.subtitle")}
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
      </div>

      {/* Sub-section Navigation Pills */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border bg-card p-1.5">
        {SECTIONS.map(({ id, icon: Icon }) => (
          <Button
            key={id}
            type="button"
            size="sm"
            variant={activeSection === id ? "default" : "ghost"}
            onClick={() => setActiveSection(id)}
            className="h-8 gap-1.5 text-xs"
          >
            <Icon className="size-3.5" />
            <span>{t(`workbench.tabs.${id}`)}</span>
          </Button>
        ))}
      </div>

      {/* Active Section */}
      {activeSection === "dashboard" && <FinancialDashboardSection />}
      {activeSection === "budget" && <BudgetAllocationSection />}
      {activeSection === "or_workbench" && <OrWorkbenchSection />}
      {activeSection === "scenarios" && <WhatIfScenariosSection />}
    </div>
  );
}
