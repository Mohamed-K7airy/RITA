import { useEffect, useState } from "react";
import {
  CalendarCheck2,
  Compass,
  FileCheck,
  Plus,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { planApi, trackingApi } from "@/api/services";
import type {
  ActionPlan,
  CheckIn,
  DecisionLog,
  MarketResearchEntry,
  SupportedLocale,
} from "@/api/types";
import { EmptyState, ErrorAlert } from "@/components/common/FeedbackStates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatSafeDate, parseDecimal } from "@/lib/formatters";
import { CHART_COLORS } from "@/lib/taxonomy";
import { isPercent0To100 } from "@/lib/validation";
import { selectActiveBusiness, useAuthStore } from "@/stores/authStore";

export function TrackingPage() {
  const { t, i18n } = useTranslation();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";
  const business = useAuthStore(selectActiveBusiness);
  const isDemo = useAuthStore((s) => s.isDemo);

  const [checkIns, setCheckIns] = useState<CheckIn[]>([]);
  const [decisions, setDecisions] = useState<DecisionLog[]>([]);
  const [research, setResearch] = useState<MarketResearchEntry[]>([]);
  const [activePlan, setActivePlan] = useState<ActionPlan | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Check-in form
  const [codActualPct, setCodActualPct] = useState("16.5");
  const [codExpectedPct, setCodExpectedPct] = useState("15.0");
  const [notes, setNotes] = useState("");

  // Decision form
  const [decTitle, setDecTitle] = useState("");
  const [decBody, setDecBody] = useState("");

  // Research form (ONLY valid backend sources: manual | google_places)
  const [resSource, setResSource] = useState<"manual" | "google_places">("manual");
  const [resQuery, setResQuery] = useState("");
  const [compName, setCompName] = useState("");

  useEffect(() => {
    if (!business) return;
    if (isDemo) {
      setCheckIns([
        {
          _id: "chk_1",
          forDate: "2026-12-01T12:00:00Z",
          reportedMetrics: [
            { factKey: "return_rate", actual: "0.22", expected: "0.20", unit: "ratio" },
          ],
          notes: "Baseline week before WhatsApp confirmation.",
        },
        {
          _id: "chk_2",
          forDate: "2026-12-08T12:00:00Z",
          reportedMetrics: [
            { factKey: "return_rate", actual: "0.18", expected: "0.18", unit: "ratio" },
          ],
          notes: "WhatsApp 15-min high-AOV COD check rolled out.",
        },
      ]);
      return;
    }

    Promise.all([
      trackingApi.listCheckIns(business._id),
      trackingApi.listDecisions(business._id),
      trackingApi.listResearch(business._id),
      planApi.listPlans(business._id),
    ])
      .then(([ci, dec, res, pl]) => {
        setCheckIns(ci.checkIns ?? []);
        setDecisions(dec.decisions ?? []);
        setResearch(res.signals ?? res.research ?? res.entries ?? []);
        const plans = pl.plans ?? [];
        setActivePlan(plans.find((p) => p.status === "active") ?? plans[0] ?? null);
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Failed to load tracking"),
      );
  }, [business, isDemo]);

  if (!business) {
    return (
      <div className="mx-auto max-w-4xl p-6">
        <EmptyState
          icon={CalendarCheck2}
          title={t("chat.createBusinessFirst")}
          description={t("tracking.subtitle")}
        />
      </div>
    );
  }

  const codSeries = checkIns.map((ci, idx) => {
    const metric = ci.reportedMetrics.find((m) => m.factKey === "return_rate");
    return {
      label: `W${idx + 1}`,
      codPct: Number((parseDecimal(metric?.actual, 0) * 100).toFixed(1)),
    };
  });

  // Compute REAL trend direction instead of hardcoded "Improving"
  const lastCod = codSeries[codSeries.length - 1]?.codPct;
  const prevCod = codSeries[codSeries.length - 2]?.codPct;
  const codTrend: "improving" | "worsening" | "stable" =
    lastCod !== undefined && prevCod !== undefined
      ? lastCod < prevCod
        ? "improving"
        : lastCod > prevCod
          ? "worsening"
          : "stable"
      : "stable";

  const handleAddCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const actual = isPercent0To100(codActualPct);
    const expected = isPercent0To100(codExpectedPct);
    if (actual === null || expected === null) {
      setError(t("profile.invalidNumber"));
      return;
    }
    if (!isDemo && !activePlan) {
      setError(
        locale === "ar"
          ? "أنشئ خطة عمل أولًا في صفحة «خطة التنفيذ» قبل تسجيل المتابعة الأسبوعية."
          : "Create an Action Plan first before logging a weekly check-in.",
      );
      return;
    }
    setError(null);
    const body = {
      ...(activePlan ? { planId: activePlan._id } : {}),
      forDate: new Date().toISOString(),
      reportedMetrics: [
        {
          factKey: "return_rate",
          actual: (actual / 100).toFixed(4),
          expected: (expected / 100).toFixed(4),
          unit: "ratio",
        },
      ],
      notes: notes.trim(),
    };
    try {
      if (isDemo) {
        setCheckIns((prev) => [...prev, { _id: `chk_${Date.now()}`, ...body }]);
      } else {
        const created = await trackingApi.createCheckIn(business._id, body);
        setCheckIns((prev) => [...prev, created]);
      }
      setNotes("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save check-in");
    }
  };

  const handleAddDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decTitle.trim() || !decBody.trim()) return;
    setError(null);
    try {
      if (isDemo) {
        setDecisions((prev) => [
          {
            _id: `dec_${Date.now()}`,
            title: decTitle.trim(),
            decision: decBody.trim(),
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ]);
      } else {
        const created = await trackingApi.createDecision(business._id, {
          title: decTitle.trim(),
          decision: decBody.trim(),
        });
        setDecisions((prev) => [created, ...prev]);
      }
      setDecTitle("");
      setDecBody("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save decision");
    }
  };

  const handleAddResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resQuery.trim()) return;
    setError(null);
    try {
      const body = {
        source: resSource,
        query: resQuery.trim(),
        competitors: compName.trim()
          ? [{ name: compName.trim(), rating: 4.2 }]
          : undefined,
      };
      if (isDemo) {
        setResearch((prev) => [
          { _id: `res_${Date.now()}`, ...body, createdAt: new Date().toISOString() },
          ...prev,
        ]);
      } else {
        const created = await trackingApi.createResearch(business._id, body);
        setResearch((prev) => [created, ...prev]);
      }
      setResQuery("");
      setCompName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run research");
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 text-start sm:p-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight">{t("tracking.title")}</h1>
        <p className="text-xs text-muted-foreground">{t("tracking.subtitle")}</p>
      </div>

      {error && <ErrorAlert message={error} />}

      <Tabs defaultValue="checkins" dir={locale === "ar" ? "rtl" : "ltr"}>
        <TabsList>
          <TabsTrigger value="checkins">
            <CalendarCheck2 className="size-3.5" />
            <span>{t("tracking.tabs.checkins")}</span>
          </TabsTrigger>
          <TabsTrigger value="decisions">
            <FileCheck className="size-3.5" />
            <span>{t("tracking.tabs.decisions")}</span>
          </TabsTrigger>
          <TabsTrigger value="research">
            <Compass className="size-3.5" />
            <span>{t("tracking.tabs.research")}</span>
          </TabsTrigger>
        </TabsList>

        {/* 1. Weekly Check-ins */}
        <TabsContent value="checkins" className="space-y-5">
          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle>{t("tracking.logCheckIn")}</CardTitle>
              {lastCod !== undefined && (
                <Badge
                  variant={
                    codTrend === "improving"
                      ? "success"
                      : codTrend === "worsening"
                        ? "danger"
                        : "secondary"
                  }
                >
                  {codTrend === "improving" ? (
                    <TrendingDown className="size-3" />
                  ) : (
                    <TrendingUp className="size-3" />
                  )}
                  <span>{t(`tracking.${codTrend}`)}</span>
                </Badge>
              )}
            </CardHeader>
            <CardContent>
              <form
                onSubmit={(e) => void handleAddCheckIn(e)}
                className="grid grid-cols-1 gap-3 sm:grid-cols-4"
              >
                <Input
                  dir="ltr"
                  value={codActualPct}
                  onChange={(e) => setCodActualPct(e.target.value)}
                  placeholder="Actual COD %"
                  required
                />
                <Input
                  dir="ltr"
                  value={codExpectedPct}
                  onChange={(e) => setCodExpectedPct(e.target.value)}
                  placeholder="Expected COD %"
                  required
                />
                <Input
                  dir="auto"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Weekly note..."
                />
                <Button type="submit" size="sm">
                  <Plus className="size-3.5" />
                  <span>{t("common.save")}</span>
                </Button>
              </form>
            </CardContent>
          </Card>

          {codSeries.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>COD Return Rate Trend (%)</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-52 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={codSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                      <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => `${v}%`} />
                      <Tooltip formatter={(val) => `${val}%`} />
                      <Line
                        type="monotone"
                        dataKey="codPct"
                        stroke={CHART_COLORS.base}
                        strokeWidth={2.5}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* 2. Decision Log */}
        <TabsContent value="decisions" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>{t("tracking.logDecision")}</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={(e) => void handleAddDecision(e)}
                className="grid grid-cols-1 gap-3 sm:grid-cols-3"
              >
                <Input
                  dir="auto"
                  value={decTitle}
                  onChange={(e) => setDecTitle(e.target.value)}
                  placeholder="Decision title"
                  required
                />
                <Input
                  dir="auto"
                  value={decBody}
                  onChange={(e) => setDecBody(e.target.value)}
                  placeholder="Decision & rationale"
                  required
                />
                <Button type="submit" size="sm">
                  <Plus className="size-3.5" />
                  <span>{t("common.save")}</span>
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="space-y-2">
            {decisions.map((d) => (
              <div
                key={d._id}
                className="flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-4 text-xs"
              >
                <div className="space-y-1">
                  <p className="font-semibold text-foreground">{d.title}</p>
                  <p className="text-muted-foreground">{d.decision}</p>
                  <p className="font-mono text-[10px] text-muted-foreground">
                    {formatSafeDate(d.decidedAt ?? d.createdAt, locale)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (!isDemo) await trackingApi.deleteDecision(business._id, d._id);
                    setDecisions((prev) => prev.filter((x) => x._id !== d._id));
                  }}
                  className="rounded p-1 text-muted-foreground hover:text-rose-500 cursor-pointer"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        </TabsContent>

        {/* 3. Market Research */}
        <TabsContent value="research" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>{t("tracking.addResearch")}</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={(e) => void handleAddResearch(e)}
                className="grid grid-cols-1 gap-3 sm:grid-cols-4"
              >
                <NativeSelect
                  value={resSource}
                  onChange={(e) =>
                    setResSource(e.target.value as "manual" | "google_places")
                  }
                >
                  <option value="manual">manual</option>
                  <option value="google_places">google_places</option>
                </NativeSelect>
                <Input
                  dir="auto"
                  value={resQuery}
                  onChange={(e) => setResQuery(e.target.value)}
                  placeholder="Category / query"
                  required
                />
                <Input
                  dir="auto"
                  value={compName}
                  onChange={(e) => setCompName(e.target.value)}
                  placeholder="Competitor name (optional)"
                />
                <Button type="submit" size="sm">
                  <Plus className="size-3.5" />
                  <span>{t("common.create")}</span>
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="space-y-2">
            {research.map((r) => (
              <Card key={r._id}>
                <CardContent className="flex flex-wrap items-center justify-between gap-2 p-4 text-xs">
                  <div>
                    <p className="font-semibold text-foreground">{r.query}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {r.competitors?.map((c) => c.name).join(" · ") || r.geo || "—"}
                    </p>
                  </div>
                  <Badge variant="secondary">{r.source}</Badge>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
