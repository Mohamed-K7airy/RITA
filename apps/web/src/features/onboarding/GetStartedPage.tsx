import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  BarChart3,
  Check,
  Cpu,
  ListChecks,
  Plus,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type {
  BusinessNiche,
  BusinessStage,
  SupportedCurrency,
} from "@/api/types";
import { LanguageToggle } from "@/components/common/LanguageToggle";
import { ProvenanceBadge } from "@/components/common/ProvenanceBadge";
import { RitaAvatar } from "@/components/common/RitaAvatar";
import { ThemeToggle } from "@/components/common/ThemeToggle";
import { Button } from "@/components/ui/button";
import {
  BUSINESS_NICHES,
  BUSINESS_STAGES,
  SUPPORTED_CURRENCIES,
} from "@/lib/taxonomy";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/authStore";

type GoalKey = "optimize_budget" | "cut_cod" | "simulate_finance" | "weekly_plan";

const GOALS: Array<{ id: GoalKey; icon: typeof Cpu }> = [
  { id: "optimize_budget", icon: Cpu },
  { id: "cut_cod", icon: TrendingUp },
  { id: "simulate_finance", icon: BarChart3 },
  { id: "weekly_plan", icon: ListChecks },
];

/**
 * Pre-Signup Interactive Get Started Flow (/get-started)
 * Inspired by Google AI Studio onboarding: 2-column matte surface,
 * 3-segment thin progress indicator, + / check option rows, and live ambient preview card.
 */
export function GetStartedPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const setGetStartedDraft = useAuthStore((s) => s.setGetStartedDraft);
  const enterDemoMode = useAuthStore((s) => s.enterDemoMode);

  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [selectedGoal, setSelectedGoal] = useState<GoalKey>("optimize_budget");
  const [hoveredGoal, setHoveredGoal] = useState<GoalKey | null>(null);
  const [niche, setNiche] = useState<BusinessNiche>("ecommerce");
  const [stage, setStage] = useState<BusinessStage>("growth");
  const [currency, setCurrency] = useState<SupportedCurrency>("EGP");

  const activePreviewGoal = hoveredGoal ?? selectedGoal;
  const ActiveGoalIcon =
    GOALS.find((g) => g.id === activePreviewGoal)?.icon ?? Cpu;

  const persistDraftAndGo = (path: "/register" | "/login" | "demo") => {
    const draft = { goal: selectedGoal, niche, stage, currency };
    setGetStartedDraft(draft);
    if (path === "demo") {
      enterDemoMode(draft);
      navigate("/app/chat");
      return;
    }
    navigate(path);
  };

  const handleNext = () => {
    if (step === 0) setStep(1);
    else if (step === 1) setStep(2);
    else persistDraftAndGo("/register");
  };

  return (
    <div className="relative flex min-h-dvh flex-col bg-background text-foreground">
      {/* Minimal Corner Controls */}
      <header className="flex items-center justify-between px-6 py-4">
        <Link to="/" className="flex items-center gap-2 text-xs font-semibold">
          <RitaAvatar size="xs" />
          <span>{t("app.name")}</span>
        </Link>
        <div className="flex items-center gap-1.5">
          <ThemeToggle compact />
          <LanguageToggle />
        </div>
      </header>

      {/* Main 2-Column Split */}
      <main className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 items-center gap-10 px-6 pb-12 pt-4 lg:grid-cols-2 lg:gap-16">
        {/* Left Interactive Column */}
        <div className="animate-rita-enter mx-auto w-full max-w-md space-y-6 text-start">
          <RitaAvatar size="md" className="rounded-2xl" />

          <div className="space-y-4">
            <h1 className="text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-3xl">
              {step === 0
                ? t("getStarted.step1Title")
                : step === 1
                  ? t("getStarted.step2Title")
                  : t("getStarted.step3Title")}
            </h1>

            {/* 3-Segment Minimal Progress Bar (AI Studio Style) */}
            <div className="flex items-center gap-1.5">
              {[0, 1, 2].map((idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Step ${idx + 1}`}
                  onClick={() => setStep(idx as 0 | 1 | 2)}
                  className={cn(
                    "h-1 rounded-full transition-all cursor-pointer",
                    idx === step
                      ? "w-8 bg-foreground"
                      : idx < step
                        ? "w-6 bg-accent-blue"
                        : "w-6 bg-border-strong",
                  )}
                />
              ))}
            </div>
          </div>

          {/* Step 1: Goal Picker (+ / Check Rows) */}
          {step === 0 && (
            <div className="space-y-2">
              {GOALS.map(({ id }) => {
                const selected = selectedGoal === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSelectedGoal(id)}
                    onMouseEnter={() => setHoveredGoal(id)}
                    onMouseLeave={() => setHoveredGoal(null)}
                    className={cn(
                      "flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-start text-sm transition-all cursor-pointer",
                      selected
                        ? "border-border-strong bg-surface-elevated text-foreground shadow-xs"
                        : "border-transparent bg-transparent text-muted-foreground hover:border-border hover:bg-surface hover:text-foreground",
                    )}
                  >
                    <span className="leading-snug">
                      {t(`getStarted.goals.${id}`)}
                    </span>
                    <span
                      className={cn(
                        "flex size-6 shrink-0 items-center justify-center rounded-full border transition-colors",
                        selected
                          ? "border-accent-blue bg-accent-blue text-white"
                          : "border-border-strong text-muted-foreground",
                      )}
                    >
                      {selected ? (
                        <Check className="size-3.5" />
                      ) : (
                        <Plus className="size-3.5" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Step 2: Business Niche, Stage & Currency */}
          {step === 1 && (
            <div className="space-y-5">
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">
                  {t("getStarted.businessFields.niche")}
                </p>
                <div className="flex flex-wrap gap-2">
                  {BUSINESS_NICHES.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setNiche(item)}
                      className={cn(
                        "rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                        niche === item
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-surface text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t(`taxonomy.niches.${item}`)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">
                  {t("getStarted.businessFields.stage")}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {BUSINESS_STAGES.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStage(st)}
                      className={cn(
                        "rounded-xl border px-3 py-2.5 text-start text-xs font-medium transition-colors cursor-pointer",
                        stage === st
                          ? "border-accent-blue bg-accent text-foreground"
                          : "border-border bg-surface text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t(`taxonomy.stages.${st}`)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">
                  {t("getStarted.businessFields.currency")}
                </p>
                <div className="flex flex-wrap gap-2">
                  {SUPPORTED_CURRENCIES.map((cur) => (
                    <button
                      key={cur}
                      type="button"
                      onClick={() => setCurrency(cur)}
                      className={cn(
                        "rounded-full border px-4 py-1.5 font-mono text-xs font-semibold transition-colors cursor-pointer",
                        currency === cur
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-surface text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {cur}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Step 3: Trust Guarantee & Launch */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="space-y-2.5">
                {(
                  t("getStarted.trustPoints", {
                    returnObjects: true,
                  }) as string[]
                ).map((point) => (
                  <div
                    key={point}
                    className="flex items-start gap-2.5 rounded-xl border border-border bg-surface p-3.5 text-xs leading-relaxed text-foreground/90"
                  >
                    <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-500" />
                    <span>{point}</span>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <ProvenanceBadge type="user_data" />
                <ProvenanceBadge type="computed" />
                <ProvenanceBadge type="optimized" />
                <ProvenanceBadge type="sourced" />
              </div>
            </div>
          )}

          {/* Footer Action Row */}
          <div className="flex items-center justify-between pt-4">
            <div className="flex items-center gap-4 text-xs">
              {step > 0 ? (
                <button
                  type="button"
                  onClick={() => setStep((s) => (s - 1) as 0 | 1 | 2)}
                  className="text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
                >
                  {t("common.back")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => persistDraftAndGo("/register")}
                  className="text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
                >
                  {t("common.skip")}
                </button>
              )}

              <button
                type="button"
                onClick={() => persistDraftAndGo("demo")}
                className="text-accent-blue transition-opacity hover:opacity-80 cursor-pointer"
              >
                {t("getStarted.orTryDemo")}
              </button>
            </div>

            <Button
              size="pill"
              onClick={handleNext}
              className="gap-1.5 px-5"
            >
              <span>
                {step === 2
                  ? t("getStarted.createAccountCta")
                  : t("common.continue")}
              </span>
              <ArrowRight className="size-3.5 rtl:rotate-180" />
            </Button>
          </div>

          <p className="text-xs text-muted-foreground">
            <Link to="/login" className="hover:text-foreground hover:underline">
              {t("getStarted.haveAccount")}
            </Link>
          </p>
        </div>

        {/* Right Ambient Preview Card (AI Studio Halo Style) */}
        <div className="relative hidden items-center justify-center lg:flex">
          <div className="studio-halo absolute inset-0 rounded-full blur-3xl opacity-80" />

          <div className="relative w-full max-w-md -rotate-1 rounded-3xl border border-border-strong bg-surface/90 p-6 text-start shadow-2xl backdrop-blur-xl transition-all duration-300">
            <div className="mb-5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="flex size-8 items-center justify-center rounded-xl bg-accent text-accent-blue">
                  <ActiveGoalIcon className="size-4" />
                </div>
                <span className="text-xs font-semibold text-foreground">
                  {t(`getStarted.preview.${activePreviewGoal}.tag`)}
                </span>
              </div>
              <span className="font-mono text-[11px] text-muted-foreground">
                {currency} · {t(`taxonomy.niches.${niche}`)}
              </span>
            </div>

            <div className="mb-6 flex items-center gap-4 rounded-2xl border border-border bg-background/70 p-4">
              <RitaAvatar variant="mascot" size="lg" className="rounded-xl" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  {t(`getStarted.preview.${activePreviewGoal}.title`)}
                </p>
                <p className="font-mono text-xs text-emerald-500">
                  {t(`getStarted.preview.${activePreviewGoal}.metric`)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center font-mono text-[11px]">
              <div className="rounded-xl border border-border bg-card p-2.5">
                <p className="text-muted-foreground">Engine</p>
                <p className="mt-0.5 font-semibold text-foreground">60fps</p>
              </div>
              <div className="rounded-xl border border-border bg-card p-2.5">
                <p className="text-muted-foreground">OR Models</p>
                <p className="mt-0.5 font-semibold text-emerald-500">4 Live</p>
              </div>
              <div className="rounded-xl border border-border bg-card p-2.5">
                <p className="text-muted-foreground">Trust</p>
                <p className="mt-0.5 font-semibold text-accent-blue">100%</p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
