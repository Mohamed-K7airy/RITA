import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Rocket,
  Sparkles,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { SupportedCurrency, SupportedLocale } from "@/api/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SUPPORTED_CURRENCIES } from "@/design-system/tokens";
import { cn } from "@/lib/utils";
import { useProfileStore } from "@/stores/profileStore";
import { useReportsStore } from "@/stores/reportsStore";
import { useUiStore, type WorkbenchTab } from "@/stores/uiStore";
import { useWorkbenchStore } from "@/stores/workbenchStore";
import { trackEvent } from "@/telemetry/telemetryClient";

const INDUSTRIES = [
  "ecommerce",
  "retail",
  "pharmacy",
  "saas",
  "services",
  "food_beverage",
] as const;

export function OnboardingModal() {
  const { t, i18n } = useTranslation();
  const isRtl = i18n.language === "ar";
  const isOpen = useReportsStore((s) => s.isOnboardingOpen);
  const setOpen = useReportsStore((s) => s.setOnboardingOpen);
  const markCompleted = useReportsStore((s) => s.markOnboardingCompleted);

  const profile = useProfileStore((s) => s.profile);
  const updateOverview = useProfileStore((s) => s.updateOverview);
  const currency = useUiStore((s) => s.currency);
  const setCurrency = useUiStore((s) => s.setCurrency);
  const setActiveTab = useUiStore((s) => s.setActiveTab);
  const workbenchInputs = useWorkbenchStore((s) => s.inputs);
  const updateWorkbenchInputs = useWorkbenchStore((s) => s.updateInputs);

  const [step, setStep] = useState(0);
  const [name, setName] = useState(profile.overview.name);
  const [industry, setIndustry] = useState(profile.overview.industry);
  const [location, setLocation] = useState(profile.overview.location);
  const [budget, setBudget] = useState(String(workbenchInputs.total_budget));
  const [fulfilmentCap, setFulfilmentCap] = useState(
    String(workbenchInputs.weekly_fulfilment_cap),
  );
  const [codReturn, setCodReturn] = useState(
    String(workbenchInputs.cod_return_rate_pct),
  );
  const [error, setError] = useState<string | null>(null);

  const PrevIcon = isRtl ? ArrowRight : ArrowLeft;
  const NextIcon = isRtl ? ArrowLeft : ArrowRight;

  const handleLanguagePick = (lng: SupportedLocale) => {
    void i18n.changeLanguage(lng);
  };

  const handleNext = async () => {
    if (step === 0) {
      if (!name.trim() || !location.trim()) {
        setError(t("profile.validation.overviewRequired"));
        return;
      }
      setError(null);
      await updateOverview({
        ...profile.overview,
        name: name.trim(),
        industry,
        location: location.trim(),
      });
      setStep(1);
      return;
    }

    if (step === 1) {
      const b = Number(budget);
      const cap = Number(fulfilmentCap);
      const cod = Number(codReturn);
      if (
        !Number.isFinite(b) ||
        b < 0 ||
        !Number.isFinite(cap) ||
        cap <= 0 ||
        !Number.isFinite(cod) ||
        cod < 0 ||
        cod > 100
      ) {
        setError(t("onboarding.validationError"));
        return;
      }
      setError(null);
      updateWorkbenchInputs(
        {
          total_budget: b,
          weekly_fulfilment_cap: cap,
          cod_return_rate_pct: cod,
        },
        currency,
      );
      setStep(2);
    }
  };

  const handleFinish = (targetTab: WorkbenchTab) => {
    const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";
    trackEvent({
      name: "onboarding_completed",
      properties: { target_tab: targetTab, locale },
    });
    markCompleted();
    setActiveTab(targetTab);
    setStep(0);
  };

  const progressPct = Math.round(((step + 1) / 3) * 100);

  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      <DialogContent className="max-w-xl">
        <DialogHeader className="space-y-2">
          <div className="flex items-center gap-2">
            <Badge variant="accent" className="gap-1">
              <Clock className="size-3" />
              <span>{t("onboarding.fastTrackBadge")}</span>
            </Badge>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {t("diagnostic.stepCounter", { current: step + 1, total: 3 })}
            </span>
          </div>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <Sparkles className="size-4 text-brand-blue" />
            <span>{t("onboarding.title")}</span>
          </DialogTitle>
          <DialogDescription>{t("onboarding.subtitle")}</DialogDescription>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full rounded-full bg-brand-blue transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </DialogHeader>

        {/* Step 1: Locale, Currency & Identity */}
        {step === 0 && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleLanguagePick("en")}
                className={cn(
                  "rounded-lg border p-3 text-start text-xs font-semibold transition-colors cursor-pointer",
                  i18n.language !== "ar"
                    ? "border-brand-blue bg-accent text-accent-foreground"
                    : "border-border bg-card text-foreground",
                )}
              >
                English (LTR)
              </button>
              <button
                type="button"
                onClick={() => handleLanguagePick("ar")}
                className={cn(
                  "rounded-lg border p-3 text-start text-xs font-semibold transition-colors cursor-pointer",
                  i18n.language === "ar"
                    ? "border-brand-blue bg-accent text-accent-foreground"
                    : "border-border bg-card text-foreground",
                )}
              >
                العربية (RTL)
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {SUPPORTED_CURRENCIES.map((code: SupportedCurrency) => (
                <Button
                  key={code}
                  type="button"
                  size="sm"
                  variant={currency === code ? "default" : "outline"}
                  onClick={() => setCurrency(code)}
                  className="h-8 text-xs"
                >
                  {t(`currency.${code}`)}
                </Button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-medium">
                <span>{t("profile.overview.fields.name")}</span>
                <input
                  type="text"
                  dir="auto"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>

              <label className="space-y-1 text-xs font-medium">
                <span>{t("profile.overview.fields.location")}</span>
                <input
                  type="text"
                  dir="auto"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>

              <label className="space-y-1 text-xs font-medium sm:col-span-2">
                <span>{t("profile.overview.fields.industry")}</span>
                <select
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {INDUSTRIES.map((k) => (
                    <option key={k} value={k}>
                      {t(`profile.overview.industries.${k}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        )}

        {/* Step 2: Quick Financial & Operational Constraints */}
        {step === 1 && (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              {t("onboarding.step2Helper")}
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-xs font-medium">
                <span>{t("workbench.budget.totalAvailable")}</span>
                <input
                  type="number"
                  min="0"
                  dir="ltr"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>

              <label className="space-y-1 text-xs font-medium">
                <span>{t("workbench.or.constraints.fulfilmentCap")}</span>
                <input
                  type="number"
                  min="1"
                  dir="ltr"
                  value={fulfilmentCap}
                  onChange={(e) => setFulfilmentCap(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>

              <label className="space-y-1 text-xs font-medium">
                <span>{t("workbench.or.constraints.codReturn")}</span>
                <input
                  type="number"
                  min="0"
                  max="100"
                  dir="ltr"
                  value={codReturn}
                  onChange={(e) => setCodReturn(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>
            </div>
          </div>
        )}

        {/* Step 3: Ready to Launch */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" />
              <div className="space-y-1 text-xs">
                <p className="font-semibold text-emerald-950">
                  {t("onboarding.readyTitle", { name })}
                </p>
                <p className="text-emerald-800">{t("onboarding.readyBody")}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleFinish("profile")}
                className="justify-start gap-1.5"
              >
                <Rocket className="size-3.5 text-brand-blue" />
                <span>{t("nav.profile")}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleFinish("simulator")}
                className="justify-start gap-1.5"
              >
                <Rocket className="size-3.5 text-brand-blue" />
                <span>{t("nav.simulator")}</span>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => handleFinish("reports")}
                className="justify-start gap-1.5"
              >
                <Rocket className="size-3.5" />
                <span>{t("nav.reports")}</span>
              </Button>
            </div>
          </div>
        )}

        {error && <p className="text-xs font-medium text-rose-600">{error}</p>}

        {/* Navigation Footer */}
        <div className="flex items-center justify-between border-t pt-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="gap-1.5"
          >
            <PrevIcon className="size-3.5" />
            <span>{t("diagnostic.previous")}</span>
          </Button>

          {step < 2 ? (
            <Button
              type="button"
              size="sm"
              onClick={() => void handleNext()}
              className="gap-1.5"
            >
              <span>{t("diagnostic.next")}</span>
              <NextIcon className="size-3.5" />
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              onClick={() => handleFinish("profile")}
            >
              {t("onboarding.finishButton")}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
