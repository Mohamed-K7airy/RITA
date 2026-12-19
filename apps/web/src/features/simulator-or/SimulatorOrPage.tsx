import { useEffect, useState } from "react";
import {
  BarChart3,
  Cpu,
  History,
  Loader2,
  Play,
  SlidersHorizontal,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { businessApi, computeApi } from "@/api/services";
import type {
  Computation,
  Fact,
  MarketingChannel,
  OrModelId,
  SupportedLocale,
} from "@/api/types";
import { CurrencyAmount } from "@/components/common/CurrencyAmount";
import { EmptyState, ErrorAlert } from "@/components/common/FeedbackStates";
import { ProvenanceBadge } from "@/components/common/ProvenanceBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  formatCurrency,
  formatSafeDate,
  parseDecimal,
  toDecimalString,
} from "@/lib/formatters";
import { CHART_COLORS, OR_MODELS } from "@/lib/taxonomy";
import { cn } from "@/lib/utils";
import { isNonNegativeNumber, isPercent0To100 } from "@/lib/validation";
import { selectActiveBusiness, useAuthStore } from "@/stores/authStore";

interface EngineOutputsView {
  monthlyRevenue: number;
  monthlyExpenses: number;
  monthlyNetProfit: number;
  profitMargin: number;
  netMarginPerOrder: number;
  breakevenCpa: number;
  breakevenRoas: number;
  scenarios: Array<{ name: string; netProfit: number }>;
}

function extractEngineView(
  comp: Computation | null,
  labels: { pessimistic: string; base: string; optimistic: string },
): EngineOutputsView | null {
  const o = (comp?.output ?? comp?.outputs) as Record<string, unknown> | null | undefined;
  if (!o) return null;
  const baseObj = (o.base ?? o.summary ?? o) as Record<string, unknown>;

  const rev = parseDecimal(
    (baseObj.monthlyEffectiveRevenue ??
      baseObj.monthlyRevenue ??
      baseObj.monthly_revenue ??
      baseObj.monthlyGrossRevenue ??
      o.monthlyRevenue) as string | number,
  );
  const net = parseDecimal(
    (baseObj.monthlyNetProfit ??
      baseObj.monthly_net_profit ??
      baseObj.netProfit) as string | number,
  );
  const rawExp =
    baseObj.monthlyExpenses ?? baseObj.monthly_expenses ?? o.monthlyExpenses;
  const exp =
    rawExp !== undefined && rawExp !== null
      ? parseDecimal(rawExp as string | number)
      : Math.max(0, rev - net);
  const margin = rev > 0 ? net / rev : 0;

  let scenarios: Array<{ name: string; netProfit: number }> = [];
  if (Array.isArray(o.scenarios)) {
    const scList = o.scenarios as Array<{
      name?: string;
      metrics?: Record<string, unknown>;
      monthlyNetProfit?: string | number;
    }>;
    const cons = scList.find(
      (s) => s.name === "conservative" || s.name === "pessimistic",
    );
    const opt = scList.find((s) => s.name === "optimistic");
    const consNet = parseDecimal(
      (cons?.metrics?.monthlyNetProfit ?? cons?.monthlyNetProfit ?? net) as
        | string
        | number,
    );
    const optNet = parseDecimal(
      (opt?.metrics?.monthlyNetProfit ?? opt?.monthlyNetProfit ?? net) as
        | string
        | number,
    );
    scenarios = [
      { name: labels.pessimistic, netProfit: consNet },
      { name: labels.base, netProfit: net },
      { name: labels.optimistic, netProfit: optNet },
    ];
  } else if (o.scenarios && typeof o.scenarios === "object") {
    const scObj = o.scenarios as Record<string, unknown>;
    const pick = (key: string) => {
      const item = scObj[key];
      if (typeof item === "number" || typeof item === "string") {
        return parseDecimal(item, net);
      }
      if (item && typeof item === "object") {
        const rec = item as Record<string, unknown>;
        return parseDecimal(
          (rec.monthlyNetProfit ?? rec.netProfit ?? rec.net_profit ?? net) as
            | string
            | number,
        );
      }
      return net;
    };
    scenarios = [
      { name: labels.pessimistic, netProfit: pick("pessimistic") },
      { name: labels.base, netProfit: pick("base") },
      { name: labels.optimistic, netProfit: pick("optimistic") },
    ];
  } else {
    scenarios = [{ name: labels.base, netProfit: net }];
  }

  return {
    monthlyRevenue: rev,
    monthlyExpenses: exp,
    monthlyNetProfit: net,
    profitMargin: margin,
    netMarginPerOrder: parseDecimal(
      (baseObj.netMarginPerOrder ??
        baseObj.contributionMarginPerOrder ??
        baseObj.net_margin_per_order) as string | number,
    ),
    breakevenCpa: parseDecimal(
      (baseObj.breakevenCpa ??
        baseObj.breakeven_cpa ??
        baseObj.contributionMarginPerOrder) as string | number,
    ),
    breakevenRoas: parseDecimal(
      (baseObj.breakevenRoas ?? baseObj.breakeven_roas) as string | number,
    ),
    scenarios,
  };
}

function factToInput(facts: Fact[], key: string, opts?: { asPercent?: boolean }): string | null {
  const f = facts.find((item) => item.key === key);
  if (!f || f.valueNumber === null || f.valueNumber === undefined) return null;
  const num = Number(f.valueNumber);
  if (!Number.isFinite(num)) return null;
  if (opts?.asPercent) {
    return (f.unit === "ratio" ? num * 100 : num).toFixed(2).replace(/\.00$/, "");
  }
  return String(f.valueNumber);
}

export function SimulatorOrPage() {
  const { t, i18n } = useTranslation();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";
  const business = useAuthStore(selectActiveBusiness);
  const isDemo = useAuthStore((s) => s.isDemo);
  const currency = business?.baseCurrency ?? "EGP";

  // Engine Inputs (hydrated from real Living Business Profile facts when logged in)
  const [aov, setAov] = useState(isDemo ? "520" : "");
  const [cogs, setCogs] = useState(isDemo ? "195" : "");
  const [shipping, setShipping] = useState(isDemo ? "55" : "0");
  const [returnPct, setReturnPct] = useState(isDemo ? "22" : "0");
  const [feePct, setFeePct] = useState(isDemo ? "2" : "0");
  const [cac, setCac] = useState(isDemo ? "48" : "0");
  const [orders, setOrders] = useState(isDemo ? "950" : "");
  const [fixedCosts, setFixedCosts] = useState(isDemo ? "65000" : "0");

  // OR State
  const [orModel, setOrModel] = useState<OrModelId>("budget_allocation");
  const [totalBudget, setTotalBudget] = useState(isDemo ? "25000" : "");
  const [channels, setChannels] = useState<MarketingChannel[]>([]);

  const [history, setHistory] = useState<Computation[]>([]);
  const [engineComp, setEngineComp] = useState<Computation | null>(null);
  const [optComp, setOptComp] = useState<Computation | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!business || isDemo) return;
    Promise.all([
      computeApi.list(business._id),
      businessApi.listFacts(business._id),
      businessApi.listChannels(business._id),
    ])
      .then(([compRes, factRes, chRes]) => {
        const list = compRes.computations ?? [];
        const loadedFacts = factRes.facts ?? [];
        const loadedChannels = chRes.channels ?? [];

        setHistory(list);
        setChannels(loadedChannels);

        const latestEngine = list.find((c) => c.kind === "engine") ?? null;
        const latestOpt =
          list.find((c) => c.kind === "optimization" || c.kind === "optimize") ??
          null;
        setEngineComp(latestEngine);
        setOptComp(latestOpt);

        // Hydrate form inputs strictly from the business's real Living Profile facts
        const fAov = factToInput(loadedFacts, "avg_order_value");
        const fCogs = factToInput(loadedFacts, "cogs_per_order");
        const fShip = factToInput(loadedFacts, "shipping_cost_per_order");
        const fRet = factToInput(loadedFacts, "return_rate", { asPercent: true });
        const fFee = factToInput(loadedFacts, "payment_fee_rate", { asPercent: true });
        const fCac = factToInput(loadedFacts, "cac");
        const fOrders = factToInput(loadedFacts, "monthly_orders");
        const fFixed = factToInput(loadedFacts, "monthly_fixed_costs");
        const fBudget = factToInput(loadedFacts, "monthly_ad_budget");

        if (fAov !== null) setAov(fAov);
        if (fCogs !== null) setCogs(fCogs);
        if (fShip !== null) setShipping(fShip);
        if (fRet !== null) setReturnPct(fRet);
        if (fFee !== null) setFeePct(fFee);
        if (fCac !== null) setCac(fCac);
        if (fOrders !== null) setOrders(fOrders);
        if (fFixed !== null) setFixedCosts(fFixed);

        if (fBudget !== null) {
          setTotalBudget(fBudget);
        } else if (loadedChannels.length > 0) {
          const sumSpend = loadedChannels.reduce(
            (acc, ch) => acc + parseDecimal(ch.currentSpend, 0),
            0,
          );
          if (sumSpend > 0) setTotalBudget(sumSpend.toFixed(2));
        }
      })
      .catch(() => undefined);
  }, [business, isDemo]);

  if (!business) {
    return (
      <div className="mx-auto max-w-4xl p-6">
        <EmptyState
          icon={SlidersHorizontal}
          title={t("chat.createBusinessFirst")}
          description={t("simulator.subtitle")}
        />
      </div>
    );
  }

  const handleRunEngine = async (e: React.FormEvent) => {
    e.preventDefault();
    const nAov = isNonNegativeNumber(aov);
    const nCogs = isNonNegativeNumber(cogs);
    const nShip = isNonNegativeNumber(shipping);
    const nRet = isPercent0To100(returnPct);
    const nFee = isPercent0To100(feePct);
    const nCac = isNonNegativeNumber(cac);
    const nOrders = isNonNegativeNumber(orders);
    const nFixed = isNonNegativeNumber(fixedCosts);

    if (
      nAov === null ||
      nCogs === null ||
      nShip === null ||
      nRet === null ||
      nFee === null ||
      nCac === null ||
      nOrders === null ||
      nFixed === null
    ) {
      setError(t("profile.invalidNumber"));
      return;
    }

    setError(null);
    setRunning(true);
    try {
      if (isDemo) {
        const deliveredRate = 1 - nRet / 100;
        const deliveredOrders = nOrders * deliveredRate;
        const monthlyRevenue = deliveredOrders * nAov;
        const variableCosts =
          deliveredOrders * (nCogs + nAov * (nFee / 100)) +
          nOrders * (nShip + nCac);
        const monthlyExpenses = variableCosts + nFixed;
        const monthlyNetProfit = monthlyRevenue - monthlyExpenses;
        const netMarginPerOrder =
          deliveredOrders > 0 ? (monthlyRevenue - variableCosts) / deliveredOrders : 0;
        const breakevenCpa = Math.max(0, nAov * (1 - nFee / 100) - nCogs - nShip);
        const breakevenRoas = breakevenCpa > 0 ? nAov / breakevenCpa : 0;

        const demoComp: Computation = {
          _id: `cmp_${Date.now()}`,
          kind: "engine",
          model: "unit_economics_scenarios",
          status: "completed",
          createdAt: new Date().toISOString(),
          outputs: {
            monthlyRevenue: toDecimalString(monthlyRevenue),
            monthlyExpenses: toDecimalString(monthlyExpenses),
            monthlyNetProfit: toDecimalString(monthlyNetProfit),
            netMarginPerOrder: toDecimalString(netMarginPerOrder),
            breakevenCpa: toDecimalString(breakevenCpa),
            breakevenRoas: toDecimalString(breakevenRoas),
            scenarios: {
              pessimistic: toDecimalString(monthlyNetProfit * 0.72),
              base: toDecimalString(monthlyNetProfit),
              optimistic: toDecimalString(monthlyNetProfit * 1.26),
            },
          },
        };
        setEngineComp(demoComp);
        setHistory((prev) => [demoComp, ...prev]);
      } else {
        const res = await computeApi.runEngine(business._id, {
          model: "unit_economics_scenarios",
          inputs: {
            avgOrderValue: toDecimalString(nAov),
            cogsPerOrder: toDecimalString(nCogs),
            shippingCostPerOrder: toDecimalString(nShip),
            returnRate: (nRet / 100).toFixed(4),
            paymentFeeRate: (nFee / 100).toFixed(4),
            cac: toDecimalString(nCac),
            monthlyOrders: String(Math.round(nOrders)),
            monthlyFixedCosts: toDecimalString(nFixed),
          },
        });
        setEngineComp(res.computation);
        setHistory((prev) => [res.computation, ...prev]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Engine computation failed");
    } finally {
      setRunning(false);
    }
  };

  const handleRunOptimize = async () => {
    const budget = isNonNegativeNumber(totalBudget);
    if (budget === null) {
      setError(t("profile.invalidNumber"));
      return;
    }
    setError(null);
    setRunning(true);
    try {
      if (isDemo) {
        const demoOpt: Computation = {
          _id: `opt_${Date.now()}`,
          kind: "optimize",
          model: orModel,
          status: "completed",
          solverStatus: "OPTIMAL",
          latencyMs: 28,
          createdAt: new Date().toISOString(),
          outputs: {
            objectiveUpliftPct: "19.4",
            bindingConstraint: "weekly_fulfilment_cap (400 orders/wk)",
            allocations: [
              { channel: "Meta Acquisition", current: Math.round(budget * 0.56), optimal: Math.round(budget * 0.34) },
              { channel: "Meta Retargeting", current: Math.round(budget * 0.24), optimal: Math.round(budget * 0.40) },
              { channel: "WhatsApp Reactivation", current: Math.round(budget * 0.20), optimal: Math.round(budget * 0.26) },
            ],
          },
        };
        setOptComp(demoOpt);
        setHistory((prev) => [demoOpt, ...prev]);
      } else {
        const res = await computeApi.runOptimize(business._id, {
          model: orModel,
          overrides: { totalBudget: toDecimalString(budget) },
          options: {
            timeLimitMs: 5000,
            returnShadowPrices: true,
            relaxIfInfeasible: true,
          },
        });
        setOptComp(res.computation);
        setHistory((prev) => [res.computation, ...prev]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Optimization failed");
    } finally {
      setRunning(false);
    }
  };

  const engineView = extractEngineView(engineComp, {
    pessimistic: t("simulator.scenarios.pessimistic"),
    base: t("simulator.scenarios.base"),
    optimistic: t("simulator.scenarios.optimistic"),
  });

  const optOutputs = ((optComp?.output ?? optComp?.outputs) ?? {}) as Record<string, unknown>;
  const optSolution = (optOutputs.solution ?? optOutputs) as Record<string, unknown>;
  const channelSpendMap = new Map(
    channels.map((ch) => [ch.key, parseDecimal(ch.currentSpend, 0)]),
  );
  const rawAllocations = Array.isArray(optSolution.allocations)
    ? (optSolution.allocations as Array<Record<string, unknown>>)
    : [];
  const optAllocations = rawAllocations.map((a) => {
    const chKey = String(a.channelKey ?? a.channel ?? a.key ?? "Channel");
    return {
      channel: chKey,
      current:
        a.current !== undefined
          ? parseDecimal(a.current as string | number)
          : (channelSpendMap.get(chKey) ?? 0),
      optimal: parseDecimal((a.recommendedSpend ?? a.optimal) as string | number),
    };
  });
  const optUpliftPct =
    optComp?.objective?.upliftPct ??
    (optOutputs.objectiveUpliftPct as string | undefined) ??
    (optOutputs.objective_uplift_pct as string | undefined) ??
    null;
  const optBindingLabel =
    optComp?.bindingConstraints && optComp.bindingConstraints.length > 0
      ? optComp.bindingConstraints
          .map((bc) => `${bc.name} (${bc.shadowPrice})`)
          .join(", ")
      : ((optOutputs.bindingConstraint ?? optOutputs.binding_constraint) as
          | string
          | undefined) ?? null;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 text-start sm:p-6">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold tracking-tight">
            {t("simulator.title")}
          </h1>
          <Badge variant="accent" className="font-mono">
            {currency}
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground">{t("simulator.subtitle")}</p>
      </div>

      {error && <ErrorAlert message={error} />}

      <Tabs defaultValue="engine" dir={locale === "ar" ? "rtl" : "ltr"}>
        <TabsList>
          <TabsTrigger value="engine">
            <BarChart3 className="size-3.5" />
            <span>{t("simulator.tabs.engine")}</span>
          </TabsTrigger>
          <TabsTrigger value="optimize">
            <Cpu className="size-3.5" />
            <span>{t("simulator.tabs.optimize")}</span>
          </TabsTrigger>
          <TabsTrigger value="history">
            <History className="size-3.5" />
            <span>
              {t("simulator.tabs.history")} ({history.length})
            </span>
          </TabsTrigger>
        </TabsList>

        {/* 1. Financial Engine */}
        <TabsContent value="engine" className="space-y-5">
          <Card>
            <CardContent className="pt-5">
              <form
                onSubmit={(e) => void handleRunEngine(e)}
                className="space-y-4"
              >
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    { k: "avgOrderValue", v: aov, set: setAov },
                    { k: "cogsPerOrder", v: cogs, set: setCogs },
                    { k: "shippingCostPerOrder", v: shipping, set: setShipping },
                    { k: "returnRate", v: returnPct, set: setReturnPct },
                    { k: "paymentFeeRate", v: feePct, set: setFeePct },
                    { k: "cac", v: cac, set: setCac },
                    { k: "monthlyOrders", v: orders, set: setOrders },
                    { k: "monthlyFixedCosts", v: fixedCosts, set: setFixedCosts },
                  ].map((field) => (
                    <label key={field.k} className="space-y-1 text-xs font-medium">
                      <span className="text-muted-foreground">
                        {t(`simulator.inputs.${field.k}`)}
                      </span>
                      <Input
                        dir="ltr"
                        value={field.v}
                        onChange={(e) => field.set(e.target.value)}
                        className="font-mono text-xs"
                      />
                    </label>
                  ))}
                </div>
                <Button type="submit" disabled={running} size="pill">
                  {running ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Play className="size-3.5" />
                  )}
                  <span>{t("simulator.runEngine")}</span>
                </Button>
              </form>
            </CardContent>
          </Card>

          {engineView && (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Card>
                  <CardContent className="space-y-1.5 p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">
                        {t("simulator.kpis.revenue")}
                      </span>
                      <ProvenanceBadge type="computed" />
                    </div>
                    <CurrencyAmount
                      value={engineView.monthlyRevenue}
                      currency={currency}
                      className="text-xl font-bold"
                    />
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="space-y-1.5 p-4">
                    <span className="text-xs text-muted-foreground">
                      {t("simulator.kpis.expenses")}
                    </span>
                    <CurrencyAmount
                      value={engineView.monthlyExpenses}
                      currency={currency}
                      className="text-xl font-bold"
                    />
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="space-y-1.5 p-4">
                    <span className="text-xs text-muted-foreground">
                      {t("simulator.kpis.netProfit")}
                    </span>
                    <CurrencyAmount
                      value={engineView.monthlyNetProfit}
                      currency={currency}
                      colorBySign
                      className="text-xl font-bold"
                    />
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="space-y-1.5 p-4">
                    <span className="text-xs text-muted-foreground">
                      {t("simulator.kpis.breakevenCpa")}
                    </span>
                    <CurrencyAmount
                      value={engineView.breakevenCpa}
                      currency={currency}
                      className="text-xl font-bold text-accent-blue"
                    />
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader className="flex-row items-center justify-between">
                  <CardTitle>3-Scenario Net Profit</CardTitle>
                  <ProvenanceBadge type="computed" />
                </CardHeader>
                <CardContent>
                  <div className="h-56 w-full" dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={engineView.scenarios}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                        <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                        <YAxis
                          tick={{ fontSize: 11 }}
                          tickFormatter={(v: number) =>
                            formatCurrency(v, currency, locale)
                          }
                        />
                        <Tooltip
                          formatter={(val) =>
                            formatCurrency(Number(val), currency, locale)
                          }
                        />
                        <Bar
                          dataKey="netProfit"
                          fill={CHART_COLORS.base}
                          radius={[6, 6, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>
            </>
          )}
        </TabsContent>

        {/* 2. OR Optimizer (4 canonical models) */}
        <TabsContent value="optimize" className="space-y-5">
          <Card>
            <CardContent className="space-y-4 pt-5">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {OR_MODELS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setOrModel(m)}
                    className={cn(
                      "rounded-xl border p-3.5 text-start transition-colors cursor-pointer",
                      orModel === m
                        ? "border-accent-blue bg-accent text-foreground"
                        : "border-border bg-surface text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <p className="text-xs font-semibold">
                      {t(`taxonomy.orModels.${m}`)}
                    </p>
                    <p className="mt-1 font-mono text-[10px] opacity-80">{m}</p>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-end gap-3">
                <label className="space-y-1 text-xs font-medium">
                  <span className="text-muted-foreground">
                    {t("simulator.inputs.totalBudget")} ({currency})
                  </span>
                  <Input
                    dir="ltr"
                    value={totalBudget}
                    onChange={(e) => setTotalBudget(e.target.value)}
                    className="w-48 font-mono text-xs"
                  />
                </label>

                <Button
                  type="button"
                  size="pill"
                  disabled={running}
                  onClick={() => void handleRunOptimize()}
                >
                  {running ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Cpu className="size-3.5" />
                  )}
                  <span>{t("simulator.runOptimize")}</span>
                </Button>
              </div>
            </CardContent>
          </Card>

          {optComp && (
            <Card>
              <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CardTitle>{t(`taxonomy.orModels.${optComp.model}`)}</CardTitle>
                  <Badge
                    variant={
                      optComp.solverStatus === "OPTIMAL"
                        ? "success"
                        : optComp.solverStatus === "RELAXED"
                          ? "warning"
                          : "danger"
                    }
                  >
                    {optComp.solverStatus || optComp.status}
                  </Badge>
                </div>
                <ProvenanceBadge type="optimized" />
              </CardHeader>
              <CardContent className="space-y-4">
                {Boolean(optUpliftPct) && (
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <span>
                      {t("simulator.kpis.uplift")}:{" "}
                      <strong className="font-mono text-emerald-500">
                        +{String(optUpliftPct)}%
                      </strong>
                    </span>
                    {Boolean(optBindingLabel) && (
                      <span className="text-muted-foreground">
                        Constraint:{" "}
                        <strong className="text-foreground">
                          {String(optBindingLabel)}
                        </strong>
                      </span>
                    )}
                  </div>
                )}

                {optAllocations.length > 0 && (
                  <div className="h-56 w-full" dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={optAllocations}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                        <XAxis dataKey="channel" tick={{ fontSize: 11 }} />
                        <YAxis
                          tick={{ fontSize: 11 }}
                          tickFormatter={(v: number) =>
                            formatCurrency(v, currency, locale)
                          }
                        />
                        <Tooltip
                          formatter={(val) =>
                            formatCurrency(Number(val), currency, locale)
                          }
                        />
                        <Bar
                          dataKey="current"
                          name="Current"
                          fill={CHART_COLORS.current}
                          radius={[4, 4, 0, 0]}
                        />
                        <Bar
                          dataKey="optimal"
                          name="OR Optimal"
                          fill={CHART_COLORS.optimal}
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* 3. Saved Computations */}
        <TabsContent value="history" className="space-y-2.5">
          {history.length === 0 ? (
            <EmptyState
              icon={History}
              title={t("simulator.tabs.history")}
              description={t("simulator.subtitle")}
            />
          ) : (
            history.map((c) => (
              <div
                key={c._id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-xs"
              >
                <div className="flex items-center gap-2">
                  <Badge
                    variant={
                      c.kind === "optimization" || c.kind === "optimize"
                        ? "success"
                        : "accent"
                    }
                  >
                    {c.kind}
                  </Badge>
                  <span className="font-mono font-semibold text-foreground">
                    {c.model}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {formatSafeDate(c.createdAt, locale, {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </span>
              </div>
            ))
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
