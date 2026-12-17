import { FileText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { EmptyState } from "@/design-system/components/EmptyState";
import { WorkbenchSkeletonGrid } from "@/design-system/components/SkeletonLoaders";

export function ReportsPlaceholder() {
  const { t } = useTranslation();

  return (
    <div className="space-y-5 text-start">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-foreground">
          {t("reports.title")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t("reports.subtitle")}
        </p>
      </div>

      <EmptyState
        icon={FileText}
        title={t("reports.emptyTitle")}
        description={t("reports.emptyDescription")}
        tag={t("reports.sprintTag")}
      />

      <WorkbenchSkeletonGrid />
    </div>
  );
}
