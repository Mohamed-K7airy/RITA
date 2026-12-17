import { CheckCircle2, Shield, ShieldCheck, ShieldOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useConsentStore } from "@/stores/consentStore";

export function ConsentBanner() {
  const { t, i18n } = useTranslation();
  const status = useConsentStore((s) => s.status);
  const updatedAt = useConsentStore((s) => s.updatedAt);
  const isPreferencesOpen = useConsentStore((s) => s.isPreferencesOpen);
  const acceptAnalytics = useConsentStore((s) => s.acceptAnalytics);
  const declineAnalytics = useConsentStore((s) => s.declineAnalytics);
  const setPreferencesOpen = useConsentStore((s) => s.setPreferencesOpen);

  const formattedUpdated = updatedAt
    ? new Intl.DateTimeFormat(
        i18n.language === "ar" ? "ar-EG-u-nu-latn" : "en-US",
        { dateStyle: "medium", timeStyle: "short" },
      ).format(new Date(updatedAt))
    : null;

  return (
    <>
      {/* Non-blocking Privacy & Analytics Consent Banner (shown only while unset) */}
      {status === "unset" && (
        <aside
          role="region"
          aria-label={t("privacy.bannerTitle")}
          className="print-hide fixed inset-x-3 bottom-16 z-40 mx-auto max-w-3xl rounded-xl border bg-card/98 p-3.5 shadow-lg backdrop-blur-sm lg:bottom-4"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5 text-start">
              <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-brand-blue">
                <Shield className="size-4" />
              </div>
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-foreground">
                  {t("privacy.bannerTitle")}
                </p>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {t("privacy.bannerDescription")}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={declineAnalytics}
                className="h-8 text-xs"
              >
                {t("privacy.essentialOnly")}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={acceptAnalytics}
                className="h-8 text-xs"
              >
                {t("privacy.acceptAnalytics")}
              </Button>
            </div>
          </div>
        </aside>
      )}

      {/* Privacy & Telemetry Preferences Modal */}
      <Dialog open={isPreferencesOpen} onOpenChange={setPreferencesOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader className="space-y-1.5">
            <DialogTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="size-4 text-brand-blue" />
              <span>{t("privacy.modalTitle")}</span>
            </DialogTitle>
            <DialogDescription>
              {t("privacy.modalSubtitle")}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 text-start">
            <div className="flex items-center justify-between gap-2 rounded-lg border bg-slate-50/80 px-3.5 py-2.5">
              <span className="text-xs font-medium text-muted-foreground">
                {t("privacy.currentStatusLabel")}
              </span>
              <Badge
                variant={status === "accepted" ? "accent" : "secondary"}
                className="gap-1"
              >
                {status === "accepted" ? (
                  <CheckCircle2 className="size-3 text-emerald-600" />
                ) : (
                  <ShieldOff className="size-3 text-muted-foreground" />
                )}
                <span>{t(`privacy.statuses.${status}`)}</span>
              </Badge>
            </div>

            <div className="space-y-1.5 rounded-lg border p-3 text-xs text-muted-foreground">
              <p className="font-semibold text-foreground">
                {t("privacy.piiGuaranteeTitle")}
              </p>
              <p className="leading-relaxed">
                {t("privacy.piiGuaranteeBody")}
              </p>
            </div>

            {formattedUpdated && (
              <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {t("profile.lastUpdated", { timestamp: formattedUpdated })}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
              <Button
                type="button"
                variant={status === "declined" ? "default" : "outline"}
                size="sm"
                onClick={() => {
                  declineAnalytics();
                  setPreferencesOpen(false);
                }}
              >
                {t("privacy.essentialOnly")}
              </Button>
              <Button
                type="button"
                variant={status === "accepted" ? "default" : "outline"}
                size="sm"
                onClick={() => {
                  acceptAnalytics();
                  setPreferencesOpen(false);
                }}
              >
                {t("privacy.acceptAnalytics")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
