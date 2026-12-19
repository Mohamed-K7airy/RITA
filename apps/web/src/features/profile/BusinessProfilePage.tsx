import { useEffect, useState } from "react";
import {
  Building2,
  Coins,
  History,
  Layers,
  Loader2,
  Package,
  Plus,
  Radio,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { businessApi } from "@/api/services";
import type {
  ChannelType,
  CostCategory,
  CostItem,
  CostPeriod,
  Fact,
  FactUnit,
  MarketingChannel,
  Product,
  ProvenanceType,
  SupportedLocale,
} from "@/api/types";
import { CurrencyAmount } from "@/components/common/CurrencyAmount";
import { EmptyState, ErrorAlert } from "@/components/common/FeedbackStates";
import { ProvenanceBadge } from "@/components/common/ProvenanceBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, NativeSelect } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatSafeDate, toDecimalString } from "@/lib/formatters";
import {
  CHANNEL_TYPES,
  COST_CATEGORIES,
  COST_PERIODS,
} from "@/lib/taxonomy";
import { isNonNegativeNumber, parseStrictNumber } from "@/lib/validation";
import { selectActiveBusiness, useAuthStore } from "@/stores/authStore";

const DEMO_FACTS: Fact[] = [
  {
    _id: "f1",
    key: "avg_order_value",
    valueNumber: "520.00",
    unit: "currency",
    currency: "EGP",
    provenanceType: "user_data",
    sourceRef: "Shopify last 30 days",
    confidence: 1,
    version: 2,
    updatedAt: new Date().toISOString(),
  },
  {
    _id: "f2",
    key: "return_rate",
    valueNumber: "0.22",
    unit: "ratio",
    provenanceType: "user_data",
    sourceRef: "Courier settlement report",
    confidence: 0.95,
    version: 2,
    updatedAt: new Date().toISOString(),
  },
  {
    _id: "f3",
    key: "cac",
    valueNumber: "48.00",
    unit: "currency",
    currency: "EGP",
    provenanceType: "sourced",
    sourceRef: "Meta Ads Manager export",
    confidence: 0.94,
    version: 1,
    updatedAt: new Date().toISOString(),
  },
  {
    _id: "f4",
    key: "monthly_fixed_costs",
    valueNumber: "65000.00",
    unit: "currency",
    currency: "EGP",
    provenanceType: "estimated",
    sourceRef: "Warehouse, staff & tools",
    confidence: 0.7,
    version: 1,
    updatedAt: new Date().toISOString(),
  },
];

export function BusinessProfilePage() {
  const { t, i18n } = useTranslation();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";
  const business = useAuthStore(selectActiveBusiness);
  const isDemo = useAuthStore((s) => s.isDemo);

  const [facts, setFacts] = useState<Fact[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [channels, setChannels] = useState<MarketingChannel[]>([]);
  const [costs, setCosts] = useState<CostItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fact Form State
  const [factKey, setFactKey] = useState("avg_order_value");
  const [factVal, setFactVal] = useState("");
  const [factUnit, setFactUnit] = useState<FactUnit>("currency");
  const [factProv, setFactProv] = useState<ProvenanceType>("user_data");
  const [factSource, setFactSource] = useState("");
  const [factConf, setFactConf] = useState("1");
  const [savingFact, setSavingFact] = useState(false);

  // Fact History Dialog
  const [historyKey, setHistoryKey] = useState<string | null>(null);
  const [historyItems, setHistoryItems] = useState<Fact[]>([]);

  // Quick Product Form
  const [sku, setSku] = useState("");
  const [prodName, setProdName] = useState("");
  const [prodPrice, setProdPrice] = useState("");
  const [prodCost, setProdCost] = useState("");

  // Quick Channel Form
  const [chKey, setChKey] = useState("");
  const [chLabel, setChLabel] = useState("");
  const [chType, setChType] = useState<ChannelType>("acquisition");
  const [chSpend, setChSpend] = useState("");
  const [chMin, setChMin] = useState("0");
  const [chMax, setChMax] = useState("");

  // Quick Cost Form
  const [costName, setCostName] = useState("");
  const [costCat, setCostCat] = useState<CostCategory>("advertising");
  const [costAmount, setCostAmount] = useState("");
  const [costPeriod, setCostPeriod] = useState<CostPeriod>("monthly");

  const currency = business?.baseCurrency ?? "EGP";

  useEffect(() => {
    if (!business) return;
    if (isDemo) {
      setFacts(DEMO_FACTS.map((f) => ({ ...f, currency: f.unit === "currency" ? currency : null })));
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([
      businessApi.listFacts(business._id),
      businessApi.listProducts(business._id),
      businessApi.listChannels(business._id),
      businessApi.listCostItems(business._id),
    ])
      .then(([f, p, ch, c]) => {
        if (cancelled) return;
        setFacts(f.facts ?? []);
        setProducts(p.products ?? []);
        setChannels(ch.channels ?? []);
        setCosts(c.costItems ?? []);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load profile");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [business, isDemo, currency]);

  if (!business) {
    return (
      <div className="mx-auto max-w-4xl p-6">
        <EmptyState
          icon={Building2}
          title={t("chat.createBusinessFirst")}
          description={t("profile.subtitle")}
        />
      </div>
    );
  }

  const handleSaveFact = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const num = isNonNegativeNumber(factVal);
    if (factUnit !== "text" && num === null) {
      setError(t("profile.invalidNumber"));
      return;
    }
    const conf = parseStrictNumber(factConf);
    if (conf === null || conf < 0 || conf > 1) {
      setError("Confidence must be between 0 and 1.");
      return;
    }
    if (factProv === "estimated" && conf > 0.7) {
      setError(t("profile.estimatedCapError"));
      return;
    }

    setSavingFact(true);
    try {
      const payload = {
        key: factKey.trim(),
        valueNumber: factUnit === "text" ? undefined : toDecimalString(num ?? 0),
        valueText: factUnit === "text" ? factVal.trim() : undefined,
        unit: factUnit,
        currency: factUnit === "currency" ? currency : undefined,
        provenanceType: factProv,
        sourceRef: factSource.trim() || "Living Profile update",
        confidence: conf,
      };
      if (isDemo) {
        setFacts((prev) => {
          const existing = prev.find((f) => f.key === payload.key);
          const nextItem: Fact = {
            _id: existing?._id ?? `f_${Date.now()}`,
            key: payload.key,
            valueNumber: payload.valueNumber,
            valueText: payload.valueText,
            unit: payload.unit,
            currency: payload.currency,
            provenanceType: payload.provenanceType,
            sourceRef: payload.sourceRef,
            confidence: conf,
            version: (existing?.version ?? 0) + 1,
            updatedAt: new Date().toISOString(),
          };
          return existing
            ? prev.map((f) => (f.key === payload.key ? nextItem : f))
            : [nextItem, ...prev];
        });
      } else {
        await businessApi.upsertFacts(business._id, [payload]);
        const refreshed = await businessApi.listFacts(business._id);
        setFacts(refreshed.facts ?? []);
      }
      setFactVal("");
      setFactSource("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save fact");
    } finally {
      setSavingFact(false);
    }
  };

  const openHistory = async (key: string) => {
    setHistoryKey(key);
    if (isDemo) {
      setHistoryItems(facts.filter((f) => f.key === key));
      return;
    }
    try {
      const res = await businessApi.getFactHistory(business._id, key);
      setHistoryItems(res.versions ?? res.history ?? []);
    } catch {
      setHistoryItems([]);
    }
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const price = isNonNegativeNumber(prodPrice);
    const unitCost = isNonNegativeNumber(prodCost);
    if (!sku.trim() || !prodName.trim() || price === null || unitCost === null) {
      setError(t("profile.invalidNumber"));
      return;
    }
    setError(null);
    const body: Omit<Product, "_id"> = {
      sku: sku.trim().toUpperCase(),
      name: { en: prodName.trim(), ar: prodName.trim() },
      price: toDecimalString(price),
      unitCost: toDecimalString(unitCost),
      currency,
    };
    try {
      if (isDemo) {
        setProducts((prev) => [{ _id: `p_${Date.now()}`, ...body }, ...prev]);
      } else {
        const created = await businessApi.createProduct(business._id, body);
        setProducts((prev) => [created, ...prev]);
      }
      setSku("");
      setProdName("");
      setProdPrice("");
      setProdCost("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add product");
    }
  };

  const handleAddChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    const spend = isNonNegativeNumber(chSpend);
    const min = isNonNegativeNumber(chMin);
    const max = isNonNegativeNumber(chMax);
    if (!chKey.trim() || !chLabel.trim() || spend === null || min === null || max === null || min > max) {
      setError("Please enter valid spend bounds (minSpend <= maxSpend).");
      return;
    }
    setError(null);
    const body: Omit<MarketingChannel, "_id"> = {
      key: chKey.trim().toLowerCase().replace(/\s+/g, "_"),
      label: { en: chLabel.trim(), ar: chLabel.trim() },
      type: chType,
      currentSpend: toDecimalString(spend),
      minSpend: toDecimalString(min),
      maxSpend: toDecimalString(max),
    };
    try {
      if (isDemo) {
        setChannels((prev) => [{ _id: `ch_${Date.now()}`, ...body }, ...prev]);
      } else {
        const created = await businessApi.createChannel(business._id, body);
        setChannels((prev) => [created, ...prev]);
      }
      setChKey("");
      setChLabel("");
      setChSpend("");
      setChMax("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add channel");
    }
  };

  const handleAddCost = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = isNonNegativeNumber(costAmount);
    if (!costName.trim() || amount === null) {
      setError(t("profile.invalidNumber"));
      return;
    }
    setError(null);
    const body: Omit<CostItem, "_id"> = {
      name: costName.trim(),
      category: costCat,
      amount: toDecimalString(amount),
      currency,
      period: costPeriod,
      provenanceType: "user_data",
    };
    try {
      if (isDemo) {
        setCosts((prev) => [{ _id: `c_${Date.now()}`, ...body }, ...prev]);
      } else {
        const created = await businessApi.createCostItem(business._id, body);
        setCosts((prev) => [created, ...prev]);
      }
      setCostName("");
      setCostAmount("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add cost");
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 text-start sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight">{t("profile.title")}</h1>
            <Badge variant="accent" className="font-mono">
              {business.baseCurrency}
            </Badge>
            <Badge variant="secondary">
              {t(`taxonomy.niches.${business.niche}`)}
            </Badge>
            <Badge variant="secondary">
              {t(`taxonomy.stages.${business.stage}`)}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">{t("profile.subtitle")}</p>
        </div>
      </div>

      {error && <ErrorAlert message={error} />}

      {loading ? (
        <div className="flex items-center gap-2 py-12 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-accent-blue" />
          <span>{t("common.loading")}</span>
        </div>
      ) : (
        <Tabs defaultValue="overview" dir={locale === "ar" ? "rtl" : "ltr"}>
          <TabsList className="w-full justify-start overflow-x-auto">
            <TabsTrigger value="overview">
              <Coins className="size-3.5" />
              <span>{t("profile.tabs.overview")}</span>
            </TabsTrigger>
            <TabsTrigger value="products">
              <Package className="size-3.5" />
              <span>
                {t("profile.tabs.products")} ({products.length})
              </span>
            </TabsTrigger>
            <TabsTrigger value="channels">
              <Radio className="size-3.5" />
              <span>
                {t("profile.tabs.channels")} ({channels.length})
              </span>
            </TabsTrigger>
            <TabsTrigger value="costs">
              <Layers className="size-3.5" />
              <span>
                {t("profile.tabs.costs")} ({costs.length})
              </span>
            </TabsTrigger>
          </TabsList>

          {/* 1. Overview & Versioned Facts */}
          <TabsContent value="overview" className="space-y-5">
            <Card>
              <CardHeader>
                <CardTitle>{t("profile.addFact")}</CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e) => void handleSaveFact(e)}
                  className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6"
                >
                  <Input
                    dir="ltr"
                    value={factKey}
                    onChange={(e) => setFactKey(e.target.value)}
                    placeholder={t("profile.factKey")}
                    className="font-mono text-xs lg:col-span-2"
                    required
                  />
                  <Input
                    dir="ltr"
                    value={factVal}
                    onChange={(e) => setFactVal(e.target.value)}
                    placeholder={t("profile.factValue")}
                    className="font-mono text-xs"
                    required
                  />
                  <NativeSelect
                    value={factUnit}
                    onChange={(e) => setFactUnit(e.target.value as FactUnit)}
                    className="text-xs"
                  >
                    <option value="currency">currency ({currency})</option>
                    <option value="ratio">ratio (0..1)</option>
                    <option value="count">count</option>
                    <option value="days">days</option>
                    <option value="text">text</option>
                  </NativeSelect>
                  <NativeSelect
                    value={factProv}
                    onChange={(e) => {
                      const next = e.target.value as ProvenanceType;
                      setFactProv(next);
                      if (next === "estimated" && Number(factConf) > 0.7) {
                        setFactConf("0.7");
                      }
                    }}
                    className="text-xs"
                  >
                    <option value="user_data">{t("provenance.user_data")}</option>
                    <option value="estimated">{t("provenance.estimated")}</option>
                    <option value="sourced">{t("provenance.sourced")}</option>
                  </NativeSelect>
                  <Button type="submit" size="sm" disabled={savingFact}>
                    {savingFact ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <>
                        <Plus className="size-3.5" />
                        <span>{t("common.save")}</span>
                      </>
                    )}
                  </Button>
                </form>
              </CardContent>
            </Card>

            {facts.length === 0 ? (
              <EmptyState
                icon={Coins}
                title={t("profile.tabs.overview")}
                description={t("profile.noFacts")}
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {facts.map((fact) => {
                  const isCurrency = fact.unit === "currency";
                  const isRatio = fact.unit === "ratio";
                  const isPercent = fact.unit === "percent";
                  const displayVal =
                    fact.valueNumber !== null && fact.valueNumber !== undefined
                      ? isPercent
                        ? Number(fact.valueNumber) / 100
                        : fact.valueNumber
                      : null;
                  return (
                    <Card key={fact._id}>
                      <CardContent className="space-y-3 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-mono text-xs font-medium text-muted-foreground">
                            {fact.key}
                          </span>
                          <ProvenanceBadge
                            type={fact.provenanceType}
                            sourceRef={fact.sourceRef}
                            asOf={fact.asOf}
                          />
                        </div>

                        <div className="text-xl font-bold text-foreground">
                          {displayVal !== null ? (
                            <CurrencyAmount
                              value={displayVal}
                              kind={
                                isRatio || isPercent
                                  ? "percent"
                                  : isCurrency
                                    ? "currency"
                                    : "number"
                              }
                              currency={fact.currency ?? currency}
                            />
                          ) : (
                            <span className="text-sm">{fact.valueText ?? "—"}</span>
                          )}
                        </div>

                        <div className="flex items-center justify-between border-t border-border pt-2 text-[11px] text-muted-foreground">
                          <span className="font-mono" dir="ltr">
                            v{fact.version} · {Math.round(fact.confidence * 100)}%
                          </span>
                          <button
                            type="button"
                            onClick={() => void openHistory(fact.key)}
                            className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                          >
                            <History className="size-3" />
                            <span>{t("profile.history")}</span>
                          </button>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </TabsContent>

          {/* 2. Products */}
          <TabsContent value="products" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>{t("profile.addProduct")}</CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e) => void handleAddProduct(e)}
                  className="grid grid-cols-1 gap-3 sm:grid-cols-5"
                >
                  <Input
                    dir="ltr"
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    placeholder="SKU-001"
                    required
                  />
                  <Input
                    dir="auto"
                    value={prodName}
                    onChange={(e) => setProdName(e.target.value)}
                    placeholder="Product name"
                    required
                  />
                  <Input
                    dir="ltr"
                    value={prodPrice}
                    onChange={(e) => setProdPrice(e.target.value)}
                    placeholder={`Price (${currency})`}
                    required
                  />
                  <Input
                    dir="ltr"
                    value={prodCost}
                    onChange={(e) => setProdCost(e.target.value)}
                    placeholder={`Unit Cost (${currency})`}
                    required
                  />
                  <Button type="submit" size="sm">
                    <Plus className="size-3.5" />
                    <span>{t("common.create")}</span>
                  </Button>
                </form>
              </CardContent>
            </Card>

            <div className="space-y-2">
              {products.map((p) => (
                <div
                  key={p._id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-foreground">
                      {p.name[locale] || p.name.en}{" "}
                      <span className="font-mono text-muted-foreground">({p.sku})</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <CurrencyAmount value={p.price} currency={p.currency} />
                    <span className="text-muted-foreground">
                      Cost: <CurrencyAmount value={p.unitCost} currency={p.currency} />
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!isDemo) await businessApi.deleteProduct(business._id, p._id);
                        setProducts((prev) => prev.filter((x) => x._id !== p._id));
                      }}
                      className="rounded p-1 text-muted-foreground hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </TabsContent>

          {/* 3. Marketing Channels */}
          <TabsContent value="channels" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>{t("profile.addChannel")}</CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e) => void handleAddChannel(e)}
                  className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-7"
                >
                  <Input
                    dir="ltr"
                    value={chKey}
                    onChange={(e) => setChKey(e.target.value)}
                    placeholder="meta_retargeting"
                    required
                  />
                  <Input
                    dir="auto"
                    value={chLabel}
                    onChange={(e) => setChLabel(e.target.value)}
                    placeholder="Channel label"
                    required
                  />
                  <NativeSelect
                    value={chType}
                    onChange={(e) => setChType(e.target.value as ChannelType)}
                  >
                    {CHANNEL_TYPES.map((ct) => (
                      <option key={ct} value={ct}>
                        {t(`taxonomy.channels.${ct}`)}
                      </option>
                    ))}
                  </NativeSelect>
                  <Input
                    dir="ltr"
                    value={chSpend}
                    onChange={(e) => setChSpend(e.target.value)}
                    placeholder="Current spend"
                    required
                  />
                  <Input
                    dir="ltr"
                    value={chMin}
                    onChange={(e) => setChMin(e.target.value)}
                    placeholder="Min spend"
                    required
                  />
                  <Input
                    dir="ltr"
                    value={chMax}
                    onChange={(e) => setChMax(e.target.value)}
                    placeholder="Max spend"
                    required
                  />
                  <Button type="submit" size="sm">
                    <Plus className="size-3.5" />
                    <span>{t("common.create")}</span>
                  </Button>
                </form>
              </CardContent>
            </Card>

            <div className="space-y-2">
              {channels.map((ch) => (
                <div
                  key={ch._id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-foreground">
                      {ch.label[locale] || ch.label.en}
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      {ch.key} · {t(`taxonomy.channels.${ch.type}`)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <CurrencyAmount value={ch.currentSpend} currency={currency} />
                    <span className="font-mono text-[11px] text-muted-foreground">
                      [{ch.minSpend} – {ch.maxSpend}]
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!isDemo) await businessApi.deleteChannel(business._id, ch._id);
                        setChannels((prev) => prev.filter((x) => x._id !== ch._id));
                      }}
                      className="rounded p-1 text-muted-foreground hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </TabsContent>

          {/* 4. Cost Items */}
          <TabsContent value="costs" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>{t("profile.addCost")}</CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e) => void handleAddCost(e)}
                  className="grid grid-cols-1 gap-3 sm:grid-cols-5"
                >
                  <Input
                    dir="auto"
                    value={costName}
                    onChange={(e) => setCostName(e.target.value)}
                    placeholder="Cost item name"
                    required
                  />
                  <NativeSelect
                    value={costCat}
                    onChange={(e) => setCostCat(e.target.value as CostCategory)}
                  >
                    {COST_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {t(`taxonomy.costs.${c}`)}
                      </option>
                    ))}
                  </NativeSelect>
                  <Input
                    dir="ltr"
                    value={costAmount}
                    onChange={(e) => setCostAmount(e.target.value)}
                    placeholder={`Amount (${currency})`}
                    required
                  />
                  <NativeSelect
                    value={costPeriod}
                    onChange={(e) => setCostPeriod(e.target.value as CostPeriod)}
                  >
                    {COST_PERIODS.map((p) => (
                      <option key={p} value={p}>
                        {t(`taxonomy.periods.${p}`)}
                      </option>
                    ))}
                  </NativeSelect>
                  <Button type="submit" size="sm">
                    <Plus className="size-3.5" />
                    <span>{t("common.create")}</span>
                  </Button>
                </form>
              </CardContent>
            </Card>

            <div className="space-y-2">
              {costs.map((item) => (
                <div
                  key={item._id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-foreground">{item.name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {t(`taxonomy.costs.${item.category}`)} ·{" "}
                      {t(`taxonomy.periods.${item.period}`)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <CurrencyAmount value={item.amount} currency={item.currency} />
                    <button
                      type="button"
                      onClick={async () => {
                        if (!isDemo) await businessApi.deleteCostItem(business._id, item._id);
                        setCosts((prev) => prev.filter((x) => x._id !== item._id));
                      }}
                      className="rounded p-1 text-muted-foreground hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </TabsContent>
        </Tabs>
      )}

      {/* Fact Version History Dialog */}
      <Dialog
        open={historyKey !== null}
        onOpenChange={(open) => !open && setHistoryKey(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-mono text-sm">
              {t("profile.history")}: {historyKey}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            {historyItems.map((h) => (
              <div
                key={h._id}
                className="flex items-center justify-between rounded-xl border border-border bg-surface p-3 text-xs"
              >
                <div>
                  <p className="font-mono font-semibold text-foreground">
                    v{h.version} · {h.valueNumber ?? h.valueText}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {formatSafeDate(h.updatedAt ?? h.createdAt, locale, {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </p>
                </div>
                <ProvenanceBadge type={h.provenanceType} />
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
