import { CalendarCheck2, Compass } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CompetitorComparisonSection } from "@/features/checkins/CompetitorComparisonSection";
import { WeeklyTrackingSection } from "@/features/checkins/WeeklyTrackingSection";
import { useTrackingStore } from "@/stores/trackingStore";

export function TrackingAndCompetitorsView() {
  const { t } = useTranslation();
  const activeSubView = useTrackingStore((s) => s.activeSubView);
  const setActiveSubView = useTrackingStore((s) => s.setActiveSubView);

  return (
    <div className="space-y-5 text-start">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              {t("tracking.title")}
            </h2>
            <Badge variant="secondary">{t("tracking.adapterBadge")}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {t("tracking.subtitle")}
          </p>
        </div>

        <div className="inline-flex rounded-lg border bg-card p-1">
          <Button
            type="button"
            size="sm"
            variant={activeSubView === "weekly" ? "default" : "ghost"}
            onClick={() => setActiveSubView("weekly")}
            className="h-8 gap-1.5 text-xs"
          >
            <CalendarCheck2 className="size-3.5" />
            <span>{t("tracking.tabs.weekly")}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={activeSubView === "competitors" ? "default" : "ghost"}
            onClick={() => setActiveSubView("competitors")}
            className="h-8 gap-1.5 text-xs"
          >
            <Compass className="size-3.5" />
            <span>{t("tracking.tabs.competitors")}</span>
          </Button>
        </div>
      </div>

      {activeSubView === "weekly" ? (
        <WeeklyTrackingSection />
      ) : (
        <CompetitorComparisonSection />
      )}
    </div>
  );
}
