import { Building2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MOCK_BUSINESS_SUMMARY } from "@/api/mocks/workspaceMock";
import { EmptyState } from "@/design-system/components/EmptyState";
import { MetricCard } from "@/design-system/components/MetricCard";
import { useUiStore } from "@/stores/uiStore";

export function ProfilePlaceholder() {
  const { t } = useTranslation();
  const currency = useUiStore((s) => s.currency);

  return (
    <div className="space-y-5 text-start">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-foreground">
          {t("profile.title")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("profile.subtitle")}</p>
      </div>

      <EmptyState
        icon={Building2}
        title={t("profile.emptyTitle")}
        description={t("profile.emptyDescription")}
        tag={t("profile.sprintTag")}
      />

      <div className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t("profile.sampleFactsHeading")}
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {MOCK_BUSINESS_SUMMARY.facts.map((fact) => (
            <MetricCard key={fact.fact_id} fact={fact} currency={currency} />
          ))}
        </div>
      </div>
    </div>
  );
}
