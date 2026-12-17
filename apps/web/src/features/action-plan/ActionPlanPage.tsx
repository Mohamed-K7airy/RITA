import { useEffect, useMemo, useState } from "react";
import { BookOpen, CheckCircle2, ListChecks, Plus, Search, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { planApi } from "@/api/services";
import type {
  ActionPlan,
  BilingualText,
  PlanStepStatus,
  Playbook,
  SupportedLocale,
} from "@/api/types";
import { EmptyState, ErrorAlert } from "@/components/common/FeedbackStates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { selectActiveBusiness, useAuthStore } from "@/stores/authStore";

const GLOSSARY = [
  {
    id: "roas",
    code: "ROAS",
    en: "Return on Ad Spend — gross revenue per unit of paid ad spend.",
    ar: "العائد على الإنفاق الإعلاني — إجمالي الإيراد لكل وحدة نقدية من الإعلانات.",
  },
  {
    id: "cac",
    code: "CAC",
    en: "Customer Acquisition Cost — total marketing spend to acquire one paying buyer.",
    ar: "تكلفة اكتساب العميل — إجمالي التسويق اللازم لاكتساب عميل فعلي واحد.",
  },
  {
    id: "aov",
    code: "AOV",
    en: "Average Order Value — average delivered revenue per order.",
    ar: "متوسط قيمة الطلب — متوسط الإيراد المحقق لكل طلب مكتمل.",
  },
  {
    id: "cod",
    code: "COD",
    en: "Cash on Delivery return rate — unpaid parcels causing double shipping drag.",
    ar: "مرتجعات الدفع عند الاستلام — طرود مرتجعة تسبب خسارة شحن مزدوجة.",
  },
  {
    id: "shadow_price",
    code: "Shadow Price",
    en: "Exact extra net profit unlocked by relaxing a binding constraint by 1 unit.",
    ar: "سعر الظل — الزيادة الدقيقة في صافي الربح عند رفع قيد تشغيلي خانق بوحدة واحدة.",
  },
];

const STATUS_OPTIONS: PlanStepStatus[] = ["todo", "in_progress", "done", "skipped"];

function pickText(val: BilingualText | string | undefined, locale: SupportedLocale): string {
  if (!val) return "";
  if (typeof val === "string") return val;
  return val[locale] || val.en || val.ar;
}

export function ActionPlanPage() {
  const { t, i18n } = useTranslation();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";
  const business = useAuthStore(selectActiveBusiness);
  const isDemo = useAuthStore((s) => s.isDemo);

  const [plans, setPlans] = useState<ActionPlan[]>([]);
  const [playbooks, setPlaybooks] = useState<Playbook[]>([]);
  const [query, setQuery] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!business) return;
    if (isDemo) {
      setPlans([
        {
          _id: "pln_demo_1",
          title: "Q4 Profit & COD Stabilization",
          status: "active",
          steps: [
            {
              stepId: "step-cod-wa",
              order: 1,
              title: {
                en: "Confirm high-AOV COD orders via WhatsApp within 15 min",
                ar: "تأكيد طلبات COD عالية القيمة عبر واتساب خلال 15 دقيقة",
              },
              status: "in_progress",
            },
            {
              stepId: "step-or-split",
              order: 2,
              title: {
                en: "Shift 5,500 EGP to Retargeting & WhatsApp Reactivation",
                ar: "نقل 5,500 ج.م إلى إعادة الاستهداف وتنشيط واتساب",
              },
              status: "todo",
            },
            {
              stepId: "step-fulfilment",
              order: 3,
              title: {
                en: "Pre-pack top-3 bundle SKUs to unlock weekly fulfilment cap",
                ar: "تجهيز باقات أكثر 3 أصناف مبيعًا لتوسيع الطاقة الأسبوعية",
              },
              status: "todo",
            },
          ],
        },
      ]);
      setPlaybooks([
        {
          playbookId: "cod-whatsapp-confirmation",
          evidenceStatus: "field_tested",
          title: {
            en: "Tiered WhatsApp COD Confirmation",
            ar: "تأكيد طلبات COD بنظام الشرائح عبر واتساب",
          },
          score: 0.94,
        },
        {
          playbookId: "meta-retargeting-budget-shift",
          evidenceStatus: "field_tested",
          title: {
            en: "Meta Retargeting Budget Shift",
            ar: "إعادة توزيع ميزانية إعادة الاستهداف في Meta",
          },
          score: 0.89,
        },
      ]);
      return;
    }

    Promise.all([
      planApi.listPlans(business._id),
      planApi.recommendedPlaybooks(business._id).catch(() => planApi.listPlaybooks()),
    ])
      .then(([pRes, pbRes]) => {
        setPlans(pRes.plans ?? []);
        setPlaybooks(pbRes.playbooks ?? []);
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Failed to load plans"),
      );
  }, [business, isDemo]);

  const activePlan =
    plans.find((p) => p.status === "active") ?? plans[0] ?? null;

  const handleStatusChange = async (
    planId: string,
    stepId: string,
    status: PlanStepStatus,
  ) => {
    if (!business) return;
    setSavingId(stepId);
    setError(null);
    try {
      if (isDemo) {
        setPlans((prev) =>
          prev.map((p) =>
            p._id !== planId
              ? p
              : {
                  ...p,
                  steps: p.steps.map((s) =>
                    s.stepId === stepId ? { ...s, status } : s,
                  ),
                },
          ),
        );
      } else {
        const updated = await planApi.updateStepStatus(
          business._id,
          planId,
          stepId,
          status,
        );
        setPlans((prev) => prev.map((p) => (p._id === planId ? updated : p)));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update step");
    } finally {
      setSavingId(null);
    }
  };

  const handleCreateStarterPlan = async () => {
    if (!business) return;
    setError(null);
    try {
      const created = await planApi.createPlan(business._id, {
        title: locale === "ar" ? "خطة النمو ذات الأولوية" : "Priority 3-Step Growth Plan",
        activate: true,
        steps: [
          {
            stepId: "step-1",
            order: 1,
            title: "Audit top margin SKUs and COD confirmation speed",
            status: "todo",
          },
          {
            stepId: "step-2",
            order: 2,
            title: "Apply OR optimal channel budget split",
            status: "todo",
          },
          {
            stepId: "step-3",
            order: 3,
            title: "Review 7-day actual vs expected metrics in check-in",
            status: "todo",
          },
        ],
      });
      setPlans((prev) => [created, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create plan");
    }
  };

  const filteredGlossary = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return GLOSSARY;
    return GLOSSARY.filter(
      (g) =>
        g.code.toLowerCase().includes(q) ||
        g.en.toLowerCase().includes(q) ||
        g.ar.includes(q),
    );
  }, [query]);

  if (!business) {
    return (
      <div className="mx-auto max-w-4xl p-6">
        <EmptyState
          icon={ListChecks}
          title={t("chat.createBusinessFirst")}
          description={t("plan.subtitle")}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 text-start sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t("plan.title")}</h1>
          <p className="text-xs text-muted-foreground">{t("plan.subtitle")}</p>
        </div>
        {!isDemo && (
          <Button size="pill" onClick={() => void handleCreateStarterPlan()}>
            <Plus className="size-3.5" />
            <span>{t("plan.createPlan")}</span>
          </Button>
        )}
      </div>

      {error && <ErrorAlert message={error} />}

      <Tabs defaultValue="active" dir={locale === "ar" ? "rtl" : "ltr"}>
        <TabsList>
          <TabsTrigger value="active">
            <ListChecks className="size-3.5" />
            <span>{t("plan.tabs.active")}</span>
          </TabsTrigger>
          <TabsTrigger value="playbooks">
            <Sparkles className="size-3.5" />
            <span>
              {t("plan.tabs.playbooks")} ({playbooks.length})
            </span>
          </TabsTrigger>
          <TabsTrigger value="glossary">
            <BookOpen className="size-3.5" />
            <span>{t("plan.tabs.glossary")}</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="active" className="space-y-3">
          {!activePlan ? (
            <EmptyState
              icon={ListChecks}
              title={t("plan.tabs.active")}
              description={t("plan.noPlan")}
              action={
                !isDemo ? (
                  <Button size="pill" onClick={() => void handleCreateStarterPlan()}>
                    {t("plan.createPlan")}
                  </Button>
                ) : undefined
              }
            />
          ) : (
            activePlan.steps.map((step) => (
              <Card key={step.stepId}>
                <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <span
                      className={cn(
                        "flex size-8 shrink-0 items-center justify-center rounded-xl font-mono text-xs font-bold",
                        step.status === "done"
                          ? "bg-emerald-500 text-white"
                          : "bg-secondary text-foreground",
                      )}
                    >
                      {step.status === "done" ? (
                        <CheckCircle2 className="size-4" />
                      ) : (
                        `0${step.order}`
                      )}
                    </span>
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-foreground">
                        {pickText(step.title, locale)}
                      </p>
                      {step.description && (
                        <p className="text-xs text-muted-foreground">
                          {pickText(step.description, locale)}
                        </p>
                      )}
                    </div>
                  </div>

                  <div
                    role="group"
                    className="inline-flex shrink-0 flex-wrap gap-1 rounded-xl border border-border bg-surface p-1"
                  >
                    {STATUS_OPTIONS.map((st) => {
                      const active = step.status === st;
                      return (
                        <button
                          key={st}
                          type="button"
                          aria-pressed={active}
                          disabled={savingId === step.stepId}
                          onClick={() =>
                            void handleStatusChange(activePlan._id, step.stepId, st)
                          }
                          className={cn(
                            "rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                            active
                              ? st === "done"
                                ? "bg-emerald-600 text-white"
                                : "bg-primary text-primary-foreground"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {t(`plan.statuses.${st}`)}
                        </button>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>

        <TabsContent value="playbooks" className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {playbooks.map((pb) => (
            <Card key={pb.playbookId}>
              <CardHeader className="flex-row items-center justify-between gap-2">
                <CardTitle>{pickText(pb.title, locale)}</CardTitle>
                {pb.evidenceStatus && (
                  <Badge variant="success">{pb.evidenceStatus}</Badge>
                )}
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-muted-foreground">
                <p className="font-mono text-[11px]">{pb.playbookId}</p>
                {typeof pb.score === "number" && (
                  <Badge variant="accent" className="font-mono">
                    Match {Math.round(pb.score * 100)}%
                  </Badge>
                )}
                {pb.missingFacts && pb.missingFacts.length > 0 && (
                  <p className="text-amber-500">
                    Missing facts: {pb.missingFacts.join(", ")}
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="glossary" className="space-y-4">
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("common.search")}
              className="ps-9"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {filteredGlossary.map((g) => (
              <Card key={g.id}>
                <CardContent className="space-y-1.5 p-4">
                  <Badge variant="accent" className="font-mono">
                    {g.code}
                  </Badge>
                  <p className="text-xs leading-relaxed text-foreground">
                    {locale === "ar" ? g.ar : g.en}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
