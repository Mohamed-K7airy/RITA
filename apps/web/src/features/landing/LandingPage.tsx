import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  ArrowUp,
  BarChart3,
  Building2,
  Check,
  ChevronRight,
  Cpu,
  FileText,
  History,
  ListChecks,
  LogIn,
  MessageSquare,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  TrendingUp,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { LanguageToggle } from "@/components/common/LanguageToggle";
import { ProvenanceBadge } from "@/components/common/ProvenanceBadge";
import { RitaAvatar } from "@/components/common/RitaAvatar";
import { ThemeToggle } from "@/components/common/ThemeToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ParticleSphereCanvas } from "@/features/landing/ParticleSphereCanvas";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/authStore";

type AudienceTab = "founders" | "ecommerce" | "operations" | "analysts";
type CapabilityKey = "or" | "engine" | "trust" | "reports";

const AUDIENCE_TABS: Array<{ id: AudienceTab; icon: typeof Sparkles }> = [
  { id: "founders", icon: Sparkles },
  { id: "ecommerce", icon: TrendingUp },
  { id: "operations", icon: Cpu },
  { id: "analysts", icon: BarChart3 },
];

const CAPABILITY_ITEMS: Array<{ key: CapabilityKey; icon: typeof Cpu }> = [
  { key: "or", icon: Cpu },
  { key: "engine", icon: BarChart3 },
  { key: "trust", icon: ShieldCheck },
  { key: "reports", icon: FileText },
];

const STUDIO_PREVIEW_DATA: Record<
  AudienceTab,
  {
    titleEn: string;
    titleAr: string;
    promptEn: string;
    promptAr: string;
    model: string;
    bulletsEn: string[];
    bulletsAr: string[];
  }
> = {
  founders: {
    titleEn: "Monthly profit & ad budget optimization",
    titleAr: "تعظيم صافي الربح وتوزيع ميزانية الإعلانات",
    promptEn:
      "We spend 24,000 EGP/mo on ads with 22% COD returns. How do we raise net profit safely?",
    promptAr:
      "ننفق 24,000 ج.م شهريًا على الإعلانات مع 22% مرتجعات COD. كيف نرفع صافي الربح بأمان؟",
    model: "budget_allocation",
    bulletsEn: [
      "1. Reallocate 5,500 EGP from cold Meta ads to Retargeting & WhatsApp (+19.4% net profit).",
      "2. Confirm COD orders above 520 EGP within 15 min to cut returns from 22.0% -> 14.5%.",
      "3. Expand weekly packing slots: Shadow Price shows fulfilment is your binding bottleneck.",
    ],
    bulletsAr: [
      "1. أعد توجيه 5,500 ج.م من إعلانات الاستحواذ إلى إعادة الاستهداف وواتساب (+19.4% ربح).",
      "2. أكّد طلبات الـ COD الأعلى من 520 ج.م خلال 15 دقيقة لخفض المرتجعات إلى 14.5%.",
      "3. وسّع طاقة التجهيز الأسبوعية: سعر الظل يثبت أنها القيد الخانق الحالي.",
    ],
  },
  ecommerce: {
    titleEn: "COD unit economics & break-even audit",
    titleAr: "تدقيق اقتصاديات طلبات COD ونقطة التعادل",
    promptEn: "What is my true contribution margin and break-even CPA after return shipping?",
    promptAr: "ما هامش المساهمة الحقيقي ونقطة تعادل CPA بعد خصم شحن المرتجعات؟",
    model: "pricing_product_mix",
    bulletsEn: [
      "1. True net margin per delivered order: 142.00 EGP (after 22% return shipping drag).",
      "2. Break-even CPA ceiling: 113.60 EGP · Break-even ROAS: 4.58x.",
      "3. Bundling top-2 SKUs lifts AOV to 690 EGP and cuts blended return impact by 34%.",
    ],
    bulletsAr: [
      "1. صافي الهامش الحقيقي لكل طلب مُسلّم: 142.00 ج.م بعد تكلفة شحن المرتجعات.",
      "2. سقف تعادل CPA: 113.60 ج.م · نقطة تعادل ROAS: 4.58x.",
      "3. تجميع أفضل منتجين يرفع متوسط الطلب إلى 690 ج.م ويخفض أثر المرتجعات 34%.",
    ],
  },
  operations: {
    titleEn: "Inventory MOQ & 14-day cashflow guard",
    titleAr: "حماية السيولة لـ 14 يومًا والحد الأدنى للطلب (MOQ)",
    promptEn: "Which SKUs should we reorder first without breaching our 14-day cash floor?",
    promptAr: "ما الأصناف التي نعيد طلبها أولًا دون كسر سقف السيولة لـ 14 يومًا؟",
    model: "inventory_cashflow",
    bulletsEn: [
      "1. Prioritize Top-6 velocity SKUs (78% of contribution margin) before seasonal restock.",
      "2. Negotiate 30-day supplier terms on SKU-014 to unlock 42,000 EGP working capital.",
      "3. Zero stockout risk projected across the next 30 days under Optimal MILP plan.",
    ],
    bulletsAr: [
      "1. امنح الأولوية لأسرع 6 أصناف حركة (تمثل 78% من هامش المساهمة).",
      "2. تفاوض على سداد 30 يومًا لصنف SKU-014 لتحرير 42,000 ج.م سيولة تشغيلية.",
      "3. صفر مخاطر نفاد مخزون خلال 30 يومًا وفق خطة التحسين المثلى.",
    ],
  },
  analysts: {
    titleEn: "3-Scenario executive report & provenance",
    titleAr: "تقرير تنفيذي بـ 3 سيناريوهات وتوثيق كامل",
    promptEn: "Generate a bilingual executive summary comparing Pessimistic, Base, and Optimistic cases.",
    promptAr: "أنشئ ملخصًا تنفيذيًا ثنائي اللغة يقارن السيناريو المتشائم والأساسي والمتفائل.",
    model: "sales_capacity",
    bulletsEn: [
      "1. All 9 financial figures verified by deterministic engine & Trust Gate (0 unverified).",
      "2. Versioned facts linked to sourceRefs with timestamps and confidence scores.",
      "3. Ready for one-click signed PDF & editable Word (.docx) export in EN & AR.",
    ],
    bulletsAr: [
      "1. تم التحقق من جميع الأرقام (9/9) عبر المحرك الحتمي وبوابة الثقة (0 غير موثّق).",
      "2. كل حقيقة مرتبطة برقم إصدار ومصدر ودرجة ثقة واضحة.",
      "3. جاهز للتصدير الفوري بصيغة PDF وWord (.docx) بالعربية والإنجليزية.",
    ],
  },
};

export function LandingPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const isAr = i18n.language === "ar";
  const authStatus = useAuthStore((s) => s.status);
  const enterDemoMode = useAuthStore((s) => s.enterDemoMode);

  const [activeTab, setActiveTab] = useState<AudienceTab>("founders");
  const [activeCap, setActiveCap] = useState<CapabilityKey>("or");
  const [heroPrompt, setHeroPrompt] = useState("");

  const preview = STUDIO_PREVIEW_DATA[activeTab];

  const handleTryDemo = () => {
    enterDemoMode();
    navigate("/app/chat");
  };

  return (
    <div className="min-h-dvh bg-background text-foreground">
      {/* Sticky Minimal Studio Navbar */}
      <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-7">
            <Link to="/" className="flex items-center gap-2.5">
              <RitaAvatar size="sm" />
              <span className="text-[15px] font-bold tracking-tight text-foreground">
                {t("app.name")}
              </span>
            </Link>

            <nav className="hidden items-center gap-6 text-xs font-medium text-muted-foreground md:flex">
              <a href="#capabilities" className="transition-colors hover:text-foreground">
                {t("landing.nav.capabilities")}
              </a>
              <a href="#cases" className="transition-colors hover:text-foreground">
                {t("landing.nav.caseStudies")}
              </a>
              <a href="#architecture" className="transition-colors hover:text-foreground">
                {t("landing.nav.playbooks")}
              </a>
              <a href="#pricing" className="transition-colors hover:text-foreground">
                {t("landing.nav.pricing")}
              </a>
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <ThemeToggle compact />
            <LanguageToggle />
            {authStatus === "authenticated" ? (
              <Button size="pill" onClick={() => navigate("/app/chat")}>
                <span>{t("landing.nav.openStudio")}</span>
                <ArrowRight className="size-3.5 rtl:rotate-180" />
              </Button>
            ) : (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate("/login")}
                  className="hidden sm:inline-flex"
                >
                  {t("landing.nav.signIn")}
                </Button>
                <Button size="pill" onClick={() => navigate("/get-started")}>
                  <LogIn className="size-3.5" />
                  <span>{t("landing.nav.getStarted")}</span>
                </Button>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
        {/* 1. Hero + Interactive 3-Column Rita Studio Preview (Google AI Studio Style) */}
        <section className="mx-auto max-w-7xl px-4 pb-16 pt-12 sm:px-6 sm:pt-16 lg:px-8">
          <div className="max-w-3xl space-y-5 text-start">
            <Badge variant="secondary" className="gap-2 px-3 py-1">
              <RitaAvatar size="xs" className="size-4 border-0" />
              <span>{t("landing.hero.badge")}</span>
            </Badge>

            <h1 className="text-3xl font-bold leading-[1.12] tracking-[-0.025em] text-foreground sm:text-5xl">
              {t("landing.hero.title")}
            </h1>

            <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
              {t("landing.hero.subtitle")}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                size="lg"
                onClick={() => navigate("/get-started")}
                className="font-semibold"
              >
                <LogIn className="size-4" />
                <span>{t("landing.hero.primaryCta")}</span>
              </Button>
              <Button
                variant="secondary"
                size="lg"
                onClick={handleTryDemo}
                className="border border-border-strong"
              >
                <span>{t("landing.hero.secondaryCta")}</span>
                <ArrowRight className="size-4 rtl:rotate-180" />
              </Button>
            </div>
          </div>

          {/* Interactive Tabbed Studio Showcase Frame */}
          <div className="mt-12 rounded-3xl border border-border bg-surface p-4 sm:p-7">
            <div className="flex flex-col items-center gap-4">
              <div className="inline-flex flex-wrap items-center justify-center gap-1 rounded-full border border-border bg-background/80 p-1">
                {AUDIENCE_TABS.map(({ id, icon: Icon }) => {
                  const active = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActiveTab(id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-all cursor-pointer",
                        active
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Icon className="size-3.5" />
                      <span>{t(`landing.hero.tabs.${id}`)}</span>
                    </button>
                  );
                })}
              </div>

              <p className="text-center text-xs text-muted-foreground sm:text-sm">
                {t(`landing.hero.tabCaption.${activeTab}`)}
              </p>
            </div>

            {/* Embedded 3-Column Studio Mockup Window */}
            <div className="relative mt-6 overflow-hidden rounded-2xl border border-border-strong bg-background shadow-2xl">
              <div className="grid grid-cols-1 lg:grid-cols-[200px_1fr_240px]">
                {/* Left Mini Rail */}
                <aside className="hidden border-e border-border bg-surface p-4 text-start lg:block">
                  <div className="mb-5 flex items-center gap-2">
                    <RitaAvatar size="xs" />
                    <span className="text-xs font-bold">{t("app.name")}</span>
                  </div>
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {t("nav.explore")}
                  </p>
                  <div className="space-y-1 text-xs">
                    <div className="flex items-center gap-2 rounded-lg bg-secondary px-2.5 py-1.5 font-medium text-foreground">
                      <MessageSquare className="size-3.5 text-accent-blue" />
                      <span>{t("nav.chat")}</span>
                    </div>
                    <div className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-muted-foreground">
                      <History className="size-3.5" />
                      <span>{t("nav.history")}</span>
                    </div>
                  </div>

                  <p className="mb-2 mt-5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {t("nav.workspace")}
                  </p>
                  <div className="space-y-1 text-xs text-muted-foreground">
                    <div className="flex items-center gap-2 px-2.5 py-1.5">
                      <Building2 className="size-3.5" />
                      <span>{t("nav.profile")}</span>
                    </div>
                    <div className="flex items-center gap-2 px-2.5 py-1.5">
                      <SlidersHorizontal className="size-3.5" />
                      <span>{t("nav.simulator")}</span>
                    </div>
                    <div className="flex items-center gap-2 px-2.5 py-1.5">
                      <ListChecks className="size-3.5" />
                      <span>{t("nav.plan")}</span>
                    </div>
                  </div>
                </aside>

                {/* Center Conversation Stream */}
                <div className="flex flex-col justify-between p-5 text-start">
                  <div>
                    <div className="mb-5 flex items-center justify-between border-b border-border pb-3">
                      <span className="text-sm font-semibold text-foreground">
                        {isAr ? preview.titleAr : preview.titleEn}
                      </span>
                      <ProvenanceBadge type="optimized" />
                    </div>

                    <div className="space-y-5 text-xs sm:text-sm">
                      <div className="space-y-1">
                        <p className="text-[11px] font-medium text-muted-foreground">
                          {isAr ? "المستخدم" : "User"}
                        </p>
                        <p className="text-foreground">
                          {isAr ? preview.promptAr : preview.promptEn}
                        </p>
                      </div>

                      <div className="space-y-2.5">
                        <div className="flex items-center gap-2">
                          <RitaAvatar size="xs" />
                          <span className="text-[11px] font-medium text-muted-foreground">
                            {t("app.shortName")}
                          </span>
                          <Badge variant="success" className="text-[10px]">
                            <ShieldCheck className="size-3" />
                            <span>
                              {isAr ? "تحليل 1.9ث · 9 أرقام موثّقة" : "Thought 1.9s · 9 verified"}
                            </span>
                          </Badge>
                        </div>

                        <div className="space-y-1.5 leading-relaxed text-foreground/95">
                          {(isAr ? preview.bulletsAr : preview.bulletsEn).map((line) => (
                            <p key={line}>{line}</p>
                          ))}
                        </div>

                        <div className="flex items-center gap-2 pt-1 text-muted-foreground">
                          <ThumbsUp className="size-3.5" />
                          <ThumbsDown className="size-3.5" />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right Run Settings / Inspector Panel */}
                <aside className="hidden border-s border-border bg-surface p-4 text-start lg:block">
                  <div className="mb-4 flex items-center justify-between text-xs font-semibold text-foreground">
                    <span>{t("chat.inspectorTitle")}</span>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      OR v2
                    </Badge>
                  </div>

                  <div className="space-y-3">
                    <div className="rounded-xl border border-border bg-card p-3">
                      <p className="text-xs font-semibold text-foreground">
                        {t(`taxonomy.orModels.${preview.model}`)}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                        {preview.model}
                      </p>
                    </div>

                    <div className="space-y-2.5 pt-2 text-xs">
                      <p className="text-[11px] font-semibold text-muted-foreground">
                        {t("chat.pipelineTools")}
                      </p>
                      {[
                        { label: "Deterministic Engine", on: true },
                        { label: "OR Solver (HiGHS)", on: true },
                        { label: "Trust Gate Verifier", on: true },
                        { label: "Hard-Filtered Playbooks", on: true },
                      ].map((tool) => (
                        <div
                          key={tool.label}
                          className="flex items-center justify-between"
                        >
                          <span className="text-[11px] text-muted-foreground">
                            {tool.label}
                          </span>
                          <span className="inline-flex h-4 w-7 items-center justify-end rounded-full bg-accent-blue p-0.5">
                            <span className="size-3 rounded-full bg-white" />
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </aside>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Dotted Glowing Particle Sphere + Floating Prompt Bar Showcase (Image 2) */}
        <section
          id="capabilities"
          className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8"
        >
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-2">
            <div className="relative flex min-h-[420px] flex-col items-center justify-between overflow-hidden rounded-3xl border border-border bg-[#07080b] p-6 text-white dark:bg-[#07080b] light:bg-[#191c24]">
              <ParticleSphereCanvas className="pointer-events-none absolute inset-0 size-full" />

              <div className="relative z-10 w-full text-start">
                <Badge
                  variant="outline"
                  className="border-white/15 bg-white/5 text-[11px] text-zinc-200"
                >
                  <Sparkles className="size-3 text-accent-blue" />
                  <span>{t("app.name")}</span>
                </Badge>
              </div>

              {/* Glowing Prompt Box over Sphere */}
              <div className="studio-prompt-glow relative z-10 w-full max-w-md rounded-2xl border border-accent-blue/40 bg-[#15171d]/95 p-4 text-start backdrop-blur-md">
                <input
                  type="text"
                  dir="auto"
                  value={heroPrompt}
                  onChange={(e) => setHeroPrompt(e.target.value)}
                  placeholder={t("landing.sphere.promptSample")}
                  className="w-full bg-transparent text-xs text-zinc-100 placeholder:text-zinc-400 focus:outline-none sm:text-sm"
                />
                <div className="mt-4 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => navigate("/get-started")}
                    aria-label={t("chat.uploadCsv")}
                    className="flex size-8 items-center justify-center rounded-full border border-white/10 text-zinc-300 transition-colors hover:bg-white/10 cursor-pointer"
                  >
                    <Plus className="size-4" />
                  </button>

                  <div className="flex items-center gap-2">
                    <span className="rounded-full px-2.5 py-1 text-[11px] text-zinc-400">
                      {t("landing.sphere.modeFast")}
                    </span>
                    <button
                      type="button"
                      onClick={handleTryDemo}
                      aria-label={t("landing.hero.primaryCta")}
                      className="flex size-8 items-center justify-center rounded-full bg-accent-blue text-white transition-transform hover:scale-105 cursor-pointer"
                    >
                      <ArrowUp className="size-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Active Capability Footer Strip */}
              <button
                type="button"
                onClick={handleTryDemo}
                className="relative z-10 flex w-full items-center justify-between rounded-2xl border border-white/10 bg-[#13151b]/90 px-4 py-3 text-start transition-colors hover:border-white/25 cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <RitaAvatar size="sm" className="border-white/15" />
                  <div>
                    <p className="text-xs font-semibold text-white">
                      {t(`landing.sphere.cards.${activeCap}.title`)}
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      {t(`landing.sphere.cards.${activeCap}.desc`)}
                    </p>
                  </div>
                </div>
                <ChevronRight className="size-4 text-zinc-400 rtl:rotate-180" />
              </button>
            </div>

            {/* Right: Capability Selector Cards */}
            <div className="space-y-4 text-start">
              <h2 className="text-2xl font-bold tracking-[-0.02em] sm:text-3xl">
                {t("landing.sphere.title")}
              </h2>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {t("landing.sphere.subtitle")}
              </p>

              <div className="grid grid-cols-1 gap-2.5 pt-2">
                {CAPABILITY_ITEMS.map(({ key, icon: Icon }) => {
                  const selected = activeCap === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setActiveCap(key)}
                      className={cn(
                        "flex items-start gap-3 rounded-2xl border p-4 text-start transition-all cursor-pointer",
                        selected
                          ? "border-accent-blue/50 bg-surface-elevated"
                          : "border-border bg-card hover:border-border-strong",
                      )}
                    >
                      <div
                        className={cn(
                          "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl",
                          selected
                            ? "bg-accent text-accent-blue"
                            : "bg-secondary text-muted-foreground",
                        )}
                      >
                        <Icon className="size-4" />
                      </div>
                      <div className="space-y-0.5">
                        <p className="text-sm font-semibold text-foreground">
                          {t(`landing.sphere.cards.${key}.title`)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {t(`landing.sphere.cards.${key}.desc`)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* 3. Case Studies 3-Card Row (Image 3) */}
        <section id="cases" className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
          <h2 className="mb-8 text-start text-2xl font-bold tracking-[-0.02em] sm:text-3xl">
            {t("landing.cases.title")}
          </h2>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {(
              [
                {
                  key: "nile",
                  gradient:
                    "from-indigo-950 via-slate-900 to-emerald-950",
                  tag: "D2C · EGP",
                },
                {
                  key: "cairo",
                  gradient:
                    "from-slate-800 via-blue-950 to-slate-950",
                  tag: "Pharmacy · OR",
                },
                {
                  key: "gulf",
                  gradient:
                    "from-zinc-800 via-neutral-900 to-sky-950",
                  tag: "Services · SAR",
                },
              ] as const
            ).map((item) => (
              <div key={item.key} className="group space-y-3 text-start">
                <div
                  className={cn(
                    "flex h-44 flex-col justify-between rounded-2xl border border-border bg-gradient-to-br p-5 text-white transition-transform duration-200 group-hover:-translate-y-0.5",
                    item.gradient,
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] text-white/75">
                      {item.tag}
                    </span>
                    <RitaAvatar size="xs" className="border-white/20" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-lg font-bold tracking-tight">
                      {t(`landing.cases.items.${item.key}.name`)}
                    </p>
                    <p className="font-mono text-xs text-emerald-300">
                      {t(`landing.cases.items.${item.key}.metric`)}
                    </p>
                  </div>
                </div>

                <div className="space-y-1 px-0.5">
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {t(`landing.cases.items.${item.key}.desc`)}
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate("/get-started")}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-foreground transition-colors hover:text-accent-blue cursor-pointer"
                  >
                    <span>{t("landing.cases.readMore")}</span>
                    <ChevronRight className="size-3.5 rtl:rotate-180" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 4. Learn / Architecture 4-Card Grid (Image 3 bottom) */}
        <section
          id="architecture"
          className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8"
        >
          <h2 className="mb-6 text-start text-2xl font-bold tracking-[-0.02em] sm:text-3xl">
            {t("landing.learn.title")}
          </h2>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {(["pipeline", "provenance", "playbooks", "privacy"] as const).map(
              (key) => (
                <div
                  key={key}
                  className="rounded-2xl border border-border bg-card p-5 text-start transition-colors hover:border-border-strong"
                >
                  <h3 className="text-sm font-semibold text-foreground">
                    {t(`landing.learn.cards.${key}.title`)}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                    {t(`landing.learn.cards.${key}.desc`)}
                  </p>
                </div>
              ),
            )}
          </div>
        </section>

        {/* 5. Pricing Section (Aligned 1:1 with Rita-Backend paymentService.js) */}
        <section id="pricing" className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="mb-10 space-y-2 text-center">
            <h2 className="text-2xl font-bold tracking-[-0.02em] sm:text-3xl">
              {t("landing.pricing.title")}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t("landing.pricing.subtitle")}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {/* Founding Package */}
            <div className="flex flex-col justify-between rounded-2xl border border-border bg-card p-6 text-start">
              <div className="space-y-4">
                <p className="text-sm font-semibold text-foreground">
                  {t("landing.pricing.founding.name")}
                </p>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-3xl font-bold tracking-tight">
                    {t("landing.pricing.founding.price")}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t("landing.pricing.founding.period")}
                  </span>
                </div>
                <ul className="space-y-2.5 pt-2 text-xs text-muted-foreground">
                  {(
                    t("landing.pricing.founding.features", {
                      returnObjects: true,
                    }) as string[]
                  ).map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-500" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Button
                variant="outline"
                className="mt-6 w-full rounded-full"
                onClick={() => navigate("/get-started")}
              >
                {t("landing.pricing.founding.cta")}
              </Button>
            </div>

            {/* Weekly Follow-up */}
            <div className="flex flex-col justify-between rounded-2xl border border-accent-blue/50 bg-surface-elevated p-6 text-start shadow-lg">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-foreground">
                    {t("landing.pricing.weekly.name")}
                  </p>
                  <Badge variant="accent">
                    {t("landing.pricing.weekly.badge")}
                  </Badge>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-3xl font-bold tracking-tight">
                    {t("landing.pricing.weekly.price")}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t("landing.pricing.weekly.period")}
                  </span>
                </div>
                <ul className="space-y-2.5 pt-2 text-xs text-foreground/90">
                  {(
                    t("landing.pricing.weekly.features", {
                      returnObjects: true,
                    }) as string[]
                  ).map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-accent-blue" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Button
                className="mt-6 w-full rounded-full"
                onClick={() => navigate("/get-started")}
              >
                {t("landing.pricing.weekly.cta")}
              </Button>
            </div>
          </div>
        </section>

        {/* Footer CTA with Gray Rita Mascot */}
        <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
          <div className="studio-halo flex flex-col items-center justify-between gap-6 rounded-3xl border border-border bg-surface p-8 text-center sm:flex-row sm:text-start">
            <div className="flex flex-col items-center gap-4 sm:flex-row">
              <RitaAvatar variant="mascot" size="xl" className="rounded-2xl" />
              <div className="space-y-1">
                <h2 className="text-xl font-bold tracking-tight sm:text-2xl">
                  {t("landing.footer.ctaTitle")}
                </h2>
                <p className="text-xs text-muted-foreground sm:text-sm">
                  {t("landing.footer.ctaSubtitle")}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button size="lg" onClick={() => navigate("/get-started")}>
                {t("landing.nav.getStarted")}
              </Button>
              <Button variant="outline" size="lg" onClick={handleTryDemo}>
                {t("landing.hero.secondaryCta")}
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border py-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 text-xs text-muted-foreground sm:px-6 lg:px-8">
          <div className="flex items-center gap-2">
            <RitaAvatar size="xs" />
            <span>{t("landing.footer.copyright")}</span>
          </div>
          <div className="flex items-center gap-4">
            <Link to="/login" className="hover:text-foreground">
              {t("landing.nav.signIn")}
            </Link>
            <Link to="/get-started" className="hover:text-foreground">
              {t("landing.nav.getStarted")}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
