import { ListChecks } from "lucide-react";
import { useTranslation } from "react-i18next";
import { EmptyState } from "@/design-system/components/EmptyState";
import { WorkbenchSkeletonGrid } from "@/design-system/components/SkeletonLoaders";

export function ActionPlanPlaceholder() {
  const { t } = useTranslation();

  return (
    <div className="space-y-5 text-start">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-foreground">
          {t("plan.title")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("plan.subtitle")}</p>
      </div>

      <EmptyState
        icon={ListChecks}
        title={t("plan.emptyTitle")}
        description={t("plan.emptyDescription")}
        tag={t("plan.sprintTag")}
      />

      <WorkbenchSkeletonGrid />
    </div>
  );
}
