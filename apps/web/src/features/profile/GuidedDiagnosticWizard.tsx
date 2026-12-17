import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Save,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { BusinessOverview, SupportedLocale } from "@/api/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useProfileStore } from "@/stores/profileStore";
import { trackEvent } from "@/telemetry/telemetryClient";

const STEP_KEYS = ["overview", "financials", "assumptions", "bottleneck"] as const;

const INDUSTRIES = [
  "ecommerce",
  "retail",
  "pharmacy",
  "saas",
  "services",
  "food_beverage",
] as const;

const MODELS = [
  "d2c_cod",
  "d2c_prepaid",
  "b2b",
  "marketplace",
  "subscription",
] as const;

const SIZES = ["solo", "2_10", "11_50", "51_200", "200_plus"] as const;

const BOTTLENECKS = [
  "high_return_rate",
  "low_net_margin",
  "high_cac",
  "fulfilment_cap",
  "cashflow_limit",
] as const;

const CHANNELS = [
  "meta_ads",
  "whatsapp",
  "google_ads",
  "organic_social",
  "retail_pos",
] as const;

interface GuidedDiagnosticWizardProps {
  onClose: () => void;
}

export function GuidedDiagnosticWizard({ onClose }: GuidedDiagnosticWizardProps) {
  const { t, i18n } = useTranslation();
  const isRtl = i18n.language === "ar";
  const profile = useProfileStore((s) => s.profile);
  const isSaving = useProfileStore((s) => s.isSaving);
  const saveDiagnosticProgress = useProfileStore((s) => s.saveDiagnosticProgress);

  const getFactVal = (key: string): string => {
    const fact = profile.facts.find((f) => f.key === key);
    if (!fact) return "";
    const num = Number(fact.value);
    if (!Number.isFinite(num)) return "";
    return fact.unit === "ratio" ? String(Number((num * 100).toFixed(1))) : String(num);
  };

  const [step, setStep] = useState<number>(
    Math.min(Math.max(profile.diagnostic.current_step, 0), STEP_KEYS.length - 1),
  );
  const [overview, setOverview] = useState<BusinessOverview>(profile.overview);
  const [financialInputs, setFinancialInputs] = useState({
    monthly_revenue: getFactVal("monthly_revenue"),
    monthly_expenses: getFactVal("monthly_expenses"),
    operating_costs: getFactVal("operating_costs"),
    profit_margin: getFactVal("profit_margin"),
    customer_acquisition_cost: getFactVal("customer_acquisition_cost"),
    avg_order_value: getFactVal("avg_order_value"),
  });
  const [budget, setBudget] = useState(
    String(profile.assumptions.available_budget),
  );
  const [primaryAssumption, setPrimaryAssumption] = useState(
    profile.assumptions.assumptions[0] ?? "",
  );
  const [primaryConstraint, setPrimaryConstraint] = useState(
    profile.assumptions.constraints[0] ?? "",
  );
  const [primaryTarget, setPrimaryTarget] = useState(
    profile.assumptions.growth_targets[0] ?? "",
  );
  const [bottleneck, setBottleneck] = useState(
    profile.diagnostic.primary_bottleneck || "high_return_rate",
  );
  const [channels, setChannels] = useState<string[]>(
    profile.diagnostic.active_channels,
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState(false);

  const validateCurrentStep = (): boolean => {
    if (step === 0) {
      if (!overview.name.trim() || !overview.location.trim()) {
        setValidationError(t("profile.validation.overviewRequired"));
        return false;
      }
    }
    if (step === 1) {
      const numericKeys = [
        "monthly_revenue",
        "monthly_expenses",
        "operating_costs",
        "customer_acquisition_cost",
        "avg_order_value",
      ] as const;
      for (const k of numericKeys) {
        const val = Number(financialInputs[k]);
        if (!Number.isFinite(val) || val < 0) {
          setValidationError(t("profile.validation.positiveNumber"));
          return false;
        }
      }
      const margin = Number(financialInputs.profit_margin);
      if (!Number.isFinite(margin) || margin < 0 || margin > 100) {
        setValidationError(t("profile.validation.percentRange"));
        return false;
      }
    }
    if (step === 2) {
      const parsedBudget = Number(budget);
      if (!Number.isFinite(parsedBudget) || parsedBudget < 0) {
        setValidationError(t("profile.validation.positiveNumber"));
        return false;
      }
    }
    if (step === 3 && channels.length === 0) {
      setValidationError(t("diagnostic.validation.selectChannel"));
      return false;
    }
    setValidationError(null);
    return true;
  };

  const buildPayload = (nextStep: number, completed: boolean) => {
    const mergeFirst = (list: string[], firstValue: string): string[] => {
      const trimmed = firstValue.trim();
      const rest = list.slice(1);
      return trimmed ? [trimmed, ...rest] : rest;
    };

    return {
      overview: {
        ...overview,
        name: overview.name.trim(),
        location: overview.location.trim(),
        description: overview.description.trim(),
      },
      factValues: {
        monthly_revenue: Number(financialInputs.monthly_revenue) || 0,
        monthly_expenses: Number(financialInputs.monthly_expenses) || 0,
        operating_costs: Number(financialInputs.operating_costs) || 0,
        profit_margin: Number(
          ((Number(financialInputs.profit_margin) || 0) / 100).toFixed(4),
        ),
        customer_acquisition_cost:
          Number(financialInputs.customer_acquisition_cost) || 0,
        avg_order_value: Number(financialInputs.avg_order_value) || 0,
      },
      assumptions: {
        available_budget: Number(budget) || 0,
        assumptions: mergeFirst(
          profile.assumptions.assumptions,
          primaryAssumption,
        ),
        constraints: mergeFirst(
          profile.assumptions.constraints,
          primaryConstraint,
        ),
        growth_targets: mergeFirst(
          profile.assumptions.growth_targets,
          primaryTarget,
        ),
      },
      diagnostic: {
        current_step: nextStep,
        completed,
        primary_bottleneck: bottleneck,
        active_channels: channels,
      },
    };
  };

  const handleSaveProgress = async () => {
    if (!validateCurrentStep()) return;
    await saveDiagnosticProgress(buildPayload(step, profile.diagnostic.completed));
    setSavedBanner(true);
    window.setTimeout(() => setSavedBanner(false), 2400);
  };

  const handleNext = async () => {
    if (!validateCurrentStep()) return;
    if (step < STEP_KEYS.length - 1) {
      const nextStep = step + 1;
      await saveDiagnosticProgress(buildPayload(nextStep, false));
      setStep(nextStep);
    } else {
      await saveDiagnosticProgress(buildPayload(STEP_KEYS.length - 1, true));
      const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";
      trackEvent({
        name: "diagnostic_completed",
        properties: { locale },
      });
      onClose();
    }
  };

  const toggleChannel = (channel: string) => {
    setChannels((prev) =>
      prev.includes(channel)
        ? prev.filter((c) => c !== channel)
        : [...prev, channel],
    );
  };

  const progressPct = Math.round(((step + 1) / STEP_KEYS.length) * 100);
  const PrevIcon = isRtl ? ArrowRight : ArrowLeft;
  const NextIcon = isRtl ? ArrowLeft : ArrowRight;

  return (
    <Card className="border-brand-blue/25 shadow-sm">
      <CardHeader className="space-y-3 border-b pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-start">
            <ClipboardList className="size-4 text-brand-blue" />
            <div>
              <CardTitle>{t("diagnostic.title")}</CardTitle>
              <CardDescription>{t("diagnostic.subtitle")}</CardDescription>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {savedBanner && (
              <Badge
                variant="outline"
                className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-800"
              >
                <CheckCircle2 className="size-3" />
                <span>{t("diagnostic.progressSaved")}</span>
              </Badge>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClose}
            >
              {t("diagnostic.backToProfile")}
            </Button>
          </div>
        </div>

        {/* Progress Bar & Step Indicators */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {t("diagnostic.stepCounter", {
                current: step + 1,
                total: STEP_KEYS.length,
              })}
            </span>
            <span className="font-mono tabular-nums" dir="ltr">
              {progressPct}%
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full rounded-full bg-brand-blue transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {STEP_KEYS.map((key, idx) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  if (idx <= step || validateCurrentStep()) {
                    setStep(idx);
                  }
                }}
                className={cn(
                  "rounded-md border px-2.5 py-1.5 text-start text-xs font-medium transition-colors cursor-pointer",
                  idx === step
                    ? "border-brand-blue bg-accent text-accent-foreground"
                    : idx < step
                      ? "border-emerald-200 bg-emerald-50/70 text-emerald-800"
                      : "border-border bg-card text-muted-foreground",
                )}
              >
                {idx + 1}. {t(`diagnostic.steps.${key}`)}
              </button>
            ))}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-5 pt-5 text-start">
        {/* Step 1: Business Overview */}
        {step === 0 && (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium">
              <span>{t("profile.overview.fields.name")}</span>
              <input
                type="text"
                dir="auto"
                value={overview.name}
                onChange={(e) =>
                  setOverview({ ...overview, name: e.target.value })
                }
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </label>

            <label className="space-y-1 text-xs font-medium">
              <span>{t("profile.overview.fields.location")}</span>
              <input
                type="text"
                dir="auto"
                value={overview.location}
                onChange={(e) =>
                  setOverview({ ...overview, location: e.target.value })
                }
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </label>

            <label className="space-y-1 text-xs font-medium">
              <span>{t("profile.overview.fields.industry")}</span>
              <select
                value={overview.industry}
                onChange={(e) =>
                  setOverview({ ...overview, industry: e.target.value })
                }
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {INDUSTRIES.map((k) => (
                  <option key={k} value={k}>
                    {t(`profile.overview.industries.${k}`)}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs font-medium">
              <span>{t("profile.overview.fields.model")}</span>
              <select
                value={overview.model}
                onChange={(e) =>
                  setOverview({ ...overview, model: e.target.value })
                }
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {MODELS.map((k) => (
                  <option key={k} value={k}>
                    {t(`profile.overview.models.${k}`)}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs font-medium sm:col-span-2">
              <span>{t("profile.overview.fields.size")}</span>
              <select
                value={overview.size}
                onChange={(e) =>
                  setOverview({ ...overview, size: e.target.value })
                }
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {SIZES.map((k) => (
                  <option key={k} value={k}>
                    {t(`profile.overview.sizes.${k}`)}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs font-medium sm:col-span-2">
              <span>{t("profile.overview.fields.description")}</span>
              <textarea
                rows={3}
                dir="auto"
                value={overview.description}
                onChange={(e) =>
                  setOverview({ ...overview, description: e.target.value })
                }
                className="w-full rounded-md border border-input bg-background p-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </label>
          </div>
        )}

        {/* Step 2: Financial Snapshot */}
        {step === 1 && (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              {t("diagnostic.financialsHelper")}
            </p>
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {(
                [
                  "monthly_revenue",
                  "monthly_expenses",
                  "operating_costs",
                  "profit_margin",
                  "customer_acquisition_cost",
                  "avg_order_value",
                ] as const
              ).map((field) => {
                const isPercent = field === "profit_margin";
                return (
                  <label key={field} className="space-y-1 text-xs font-medium">
                    <span>
                      {t(`profile.facts.${field}`)}
                      {isPercent ? " (%)" : ""}
                    </span>
                    <input
                      type="number"
                      min="0"
                      max={isPercent ? "100" : undefined}
                      step="any"
                      dir="ltr"
                      value={financialInputs[field]}
                      onChange={(e) =>
                        setFinancialInputs((prev) => ({
                          ...prev,
                          [field]: e.target.value,
                        }))
                      }
                      className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* Step 3: Assumptions, Constraints & Budget */}
        {step === 2 && (
          <div className="space-y-3.5">
            <label className="block space-y-1 text-xs font-medium">
              <span>{t("profile.assumptions.budgetLabel")}</span>
              <input
                type="number"
                min="0"
                dir="ltr"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring sm:w-56"
              />
            </label>

            <label className="block space-y-1 text-xs font-medium">
              <span>{t("diagnostic.primaryAssumptionLabel")}</span>
              <input
                type="text"
                dir="auto"
                value={primaryAssumption}
                onChange={(e) => setPrimaryAssumption(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </label>

            <label className="block space-y-1 text-xs font-medium">
              <span>{t("diagnostic.primaryConstraintLabel")}</span>
              <input
                type="text"
                dir="auto"
                value={primaryConstraint}
                onChange={(e) => setPrimaryConstraint(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </label>

            <label className="block space-y-1 text-xs font-medium">
              <span>{t("diagnostic.primaryTargetLabel")}</span>
              <input
                type="text"
                dir="auto"
                value={primaryTarget}
                onChange={(e) => setPrimaryTarget(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </label>
          </div>
        )}

        {/* Step 4: Bottleneck & Channels */}
        {step === 3 && (
          <div className="space-y-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-foreground">
                {t("diagnostic.bottleneckQuestion")}
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {BOTTLENECKS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setBottleneck(item)}
                    className={cn(
                      "rounded-lg border p-3 text-start text-xs font-medium transition-colors cursor-pointer",
                      bottleneck === item
                        ? "border-brand-blue bg-accent text-accent-foreground"
                        : "border-border bg-card text-foreground hover:bg-secondary/60",
                    )}
                  >
                    {t(`diagnostic.bottlenecks.${item}`)}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-foreground">
                {t("diagnostic.channelsQuestion")}
              </p>
              <div className="flex flex-wrap gap-2">
                {CHANNELS.map((ch) => {
                  const active = channels.includes(ch);
                  return (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => toggleChannel(ch)}
                      className={cn(
                        "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                        active
                          ? "border-brand-blue bg-brand-navy text-white"
                          : "border-border bg-card text-foreground hover:bg-secondary",
                      )}
                    >
                      {t(`diagnostic.channels.${ch}`)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {validationError && (
          <p className="text-xs font-medium text-rose-600">{validationError}</p>
        )}

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={step === 0 || isSaving}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              className="gap-1.5"
            >
              <PrevIcon className="size-3.5" />
              <span>{t("diagnostic.previous")}</span>
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isSaving}
              onClick={() => void handleSaveProgress()}
              className="gap-1.5"
            >
              <Save className="size-3.5" />
              <span>{t("diagnostic.saveProgress")}</span>
            </Button>
          </div>

          <Button
            type="button"
            size="sm"
            disabled={isSaving}
            onClick={() => void handleNext()}
            className="gap-1.5"
          >
            <span>
              {step === STEP_KEYS.length - 1
                ? t("diagnostic.complete")
                : t("diagnostic.next")}
            </span>
            <NextIcon className="size-3.5" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
