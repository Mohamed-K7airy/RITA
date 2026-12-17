import { Layers, MessageSquarePlus, Rocket, Shield, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CurrencySelector } from "@/design-system/components/CurrencySelector";
import { LanguageSwitcher } from "@/design-system/components/LanguageSwitcher";
import { StagePill } from "@/design-system/components/StagePill";
import { useConsentStore } from "@/stores/consentStore";
import { useReportsStore } from "@/stores/reportsStore";
import { useStreamStore } from "@/stream/streamStore";
import { useUiStore } from "@/stores/uiStore";

interface AppHeaderProps {
  businessName: string;
}

export function AppHeader({ businessName }: AppHeaderProps) {
  const { t } = useTranslation();
  const showDesignSystem = useUiStore((s) => s.showDesignSystem);
  const setShowDesignSystem = useUiStore((s) => s.setShowDesignSystem);
  const setFeedbackOpen = useUiStore((s) => s.setFeedbackOpen);
  const setOnboardingOpen = useReportsStore((s) => s.setOnboardingOpen);
  const consentStatus = useConsentStore((s) => s.status);
  const setPreferencesOpen = useConsentStore((s) => s.setPreferencesOpen);
  const activeStage = useStreamStore((s) => s.activeStage);
  const isStreaming = useStreamStore((s) => s.isStreaming);

  return (
    <header className="print-hide sticky top-0 z-30 border-b bg-card/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-3 px-4 lg:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-navy text-white shadow-xs">
            <Sparkles className="size-4" />
          </div>
          <div className="min-w-0 text-start">
            <div className="flex items-center gap-2">
              <span className="text-base font-bold tracking-tight text-foreground">
                {t("app.name")}
              </span>
              <Badge
                variant="secondary"
                className="hidden shrink-0 whitespace-nowrap lg:inline-flex"
              >
                {t("app.phaseBadge")}
              </Badge>
            </div>
            <p className="hidden truncate text-xs text-muted-foreground sm:block">
              {businessName} · {t("app.tagline")}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="hidden md:block">
            <StagePill stage={activeStage} active={isStreaming} />
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setFeedbackOpen(true)}
            aria-label={t("feedback.triggerButton")}
            title={t("feedback.triggerButton")}
            className="hidden size-8 shrink-0 gap-1.5 p-0 sm:inline-flex xl:w-auto xl:px-2.5"
          >
            <MessageSquarePlus className="size-3.5 text-brand-blue" />
            <span className="hidden xl:inline">
              {t("feedback.triggerButton")}
            </span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setPreferencesOpen(true)}
            aria-label={t("privacy.modalTitle")}
            title={t("privacy.modalTitle")}
            className="size-8 shrink-0 p-0 sm:w-auto sm:px-2.5"
          >
            <Shield
              className={`size-3.5 ${
                consentStatus === "accepted"
                  ? "text-emerald-600"
                  : "text-muted-foreground"
              }`}
            />
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setOnboardingOpen(true)}
            aria-label={t("onboarding.triggerButton")}
            className="size-8 shrink-0 gap-1.5 p-0 md:w-auto md:px-3"
          >
            <Rocket className="size-3.5 text-brand-blue" />
            <span className="hidden md:inline">
              {t("onboarding.triggerButton")}
            </span>
          </Button>

          <Button
            type="button"
            variant={showDesignSystem ? "default" : "outline"}
            size="sm"
            onClick={() => setShowDesignSystem(!showDesignSystem)}
            aria-label={
              showDesignSystem
                ? t("app.backToWorkspace")
                : t("app.designSystemToggle")
            }
            className="hidden size-8 shrink-0 gap-1.5 p-0 sm:inline-flex sm:w-auto sm:px-3"
          >
            <Layers className="size-3.5" />
            <span className="hidden sm:inline">
              {showDesignSystem
                ? t("app.backToWorkspace")
                : t("app.designSystemToggle")}
            </span>
          </Button>

          <CurrencySelector />
          <LanguageSwitcher />
        </div>
      </div>
    </header>
  );
}
