import { CheckCircle2, ClipboardList, Clock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessAssumptionsCard } from "@/features/profile/BusinessAssumptionsCard";
import { BusinessOverviewCard } from "@/features/profile/BusinessOverviewCard";
import { FinancialFactsSection } from "@/features/profile/FinancialFactsSection";
import { GuidedDiagnosticWizard } from "@/features/profile/GuidedDiagnosticWizard";
import { useProfileStore } from "@/stores/profileStore";

export function LivingBusinessProfile() {
  const { t, i18n } = useTranslation();
  const profile = useProfileStore((s) => s.profile);
  const isDiagnosticOpen = useProfileStore((s) => s.isDiagnosticOpen);
  const lastSavedNotice = useProfileStore((s) => s.lastSavedNotice);
  const setDiagnosticOpen = useProfileStore((s) => s.setDiagnosticOpen);

  const formattedUpdated = new Intl.DateTimeFormat(
    i18n.language === "ar" ? "ar-EG-u-nu-latn" : "en-US",
    {
      dateStyle: "medium",
      timeStyle: "short",
    },
  ).format(new Date(profile.last_updated_at));

  const diagnosticLabel = profile.diagnostic.completed
    ? t("diagnostic.retakeButton")
    : profile.diagnostic.saved_at
      ? t("diagnostic.resumeButton")
      : t("diagnostic.startButton");

  return (
    <div className="space-y-5 text-start">
      {/* Top Living Profile Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              {t("profile.title")}
            </h2>
            {profile.diagnostic.completed && (
              <Badge
                variant="outline"
                className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-800"
              >
                <CheckCircle2 className="size-3" />
                <span>{t("diagnostic.completedBadge")}</span>
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span>{t("profile.subtitle")}</span>
            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
              <Clock className="size-3" />
              <span>
                {t("profile.lastUpdated", { timestamp: formattedUpdated })}
              </span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {lastSavedNotice && !isDiagnosticOpen && (
            <Badge
              variant="outline"
              className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-800"
            >
              <CheckCircle2 className="size-3" />
              <span>{t("profile.savedBadge")}</span>
            </Badge>
          )}
          <Button
            type="button"
            variant={isDiagnosticOpen ? "secondary" : "default"}
            size="sm"
            onClick={() => setDiagnosticOpen(!isDiagnosticOpen)}
            className="gap-1.5"
          >
            <ClipboardList className="size-3.5" />
            <span>
              {isDiagnosticOpen
                ? t("diagnostic.backToProfile")
                : diagnosticLabel}
            </span>
          </Button>
        </div>
      </div>

      {isDiagnosticOpen ? (
        <GuidedDiagnosticWizard onClose={() => setDiagnosticOpen(false)} />
      ) : (
        <div className="space-y-5">
          <BusinessOverviewCard />
          <FinancialFactsSection />
          <BusinessAssumptionsCard />
        </div>
      )}
    </div>
  );
}
