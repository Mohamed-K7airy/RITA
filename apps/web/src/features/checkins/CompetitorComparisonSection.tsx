import { useState } from "react";
import {
  Check,
  Compass,
  Plus,
  Star,
  Trash2,
  TrendingUp,
  X,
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
import type { SupportedLocale } from "@/api/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ProvenanceBadge } from "@/design-system/components/ProvenanceBadge";
import { CHART_COLORS } from "@/design-system/tokens";
import { useProfileStore } from "@/stores/profileStore";
import { useTrackingStore } from "@/stores/trackingStore";

export function CompetitorComparisonSection() {
  const { t, i18n } = useTranslation();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";

  const businessName = useProfileStore((s) => s.profile.overview.name);
  const competitors = useTrackingStore((s) => s.competitors);
  const saturation = useTrackingStore((s) => s.marketSaturation);
  const addManualCompetitor = useTrackingStore((s) => s.addManualCompetitor);
  const removeCompetitor = useTrackingStore((s) => s.removeCompetitor);

  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState("");
  const [rating, setRating] = useState("4.2");
  const [priceIndex, setPriceIndex] = useState("105");
  const [deliveryDays, setDeliveryDays] = useState("3");
  const [codOffered, setCodOffered] = useState(true);
  const [gapNote, setGapNote] = useState("");

  const handleAdd = () => {
    if (!name.trim()) return;
    addManualCompetitor({
      name,
      rating: Math.min(5, Math.max(1, Number(rating) || 4.0)),
      avg_price_index: Math.max(50, Number(priceIndex) || 100),
      delivery_speed_days: Math.max(1, Number(deliveryDays) || 3),
      cod_offered: codOffered,
      gap_note: gapNote,
    });
    setName("");
    setGapNote("");
    setShowAdd(false);
  };

  const shortenLabel = (text: string) =>
    text.length > 11 ? `${text.slice(0, 10)}…` : text;

  const chartData = [
    {
      name: shortenLabel(t("competitors.youTag")),
      fullName: `${businessName} (${t("competitors.youTag")})`,
      demand: 82,
      priceIndex: 100,
    },
    ...competitors.map((c) => ({
      name: shortenLabel(c.name),
      fullName: c.name,
      demand: c.demand_score,
      priceIndex: c.avg_price_index,
    })),
  ];

  return (
    <div className="space-y-4 text-start">
      {/* Market Saturation Card */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
          <div className="flex items-center gap-2">
            <Compass className="size-4 text-brand-blue" />
            <CardTitle className="text-sm">
              {t("competitors.saturationTitle")}
            </CardTitle>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="accent" className="gap-1">
              <TrendingUp className="size-3" />
              <span>
                {t(`competitors.trends.${saturation.trend_direction}`)}
              </span>
            </Badge>
            <ProvenanceBadge type="sourced" asOf={saturation.as_of} />
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-muted-foreground">
              {t("competitors.saturationScoreLabel")}
            </span>
            <span className="font-mono font-bold tabular-nums" dir="ltr">
              {saturation.saturation_score} / 100
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full rounded-full bg-amber-500 transition-all"
              style={{ width: `${saturation.saturation_score}%` }}
            />
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {saturation.signal_summary[locale]}
          </p>
        </CardContent>
      </Card>

      {/* Competitor Comparison Chart */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
          <CardTitle className="text-sm">
            {t("competitors.chartTitle")}
          </CardTitle>
          <ProvenanceBadge type="sourced" />
        </CardHeader>
        <CardContent className="min-w-0">
          <div className="h-60 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 8, right: 8, left: 0, bottom: 16 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis
                  dataKey="name"
                  interval={0}
                  angle={-20}
                  textAnchor="end"
                  height={52}
                  tick={{ fontSize: 10 }}
                />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip
                  labelFormatter={(_, payload) =>
                    (payload?.[0]?.payload as { fullName?: string } | undefined)
                      ?.fullName ?? ""
                  }
                />
                <Bar
                  dataKey="demand"
                  name={t("competitors.demandCol")}
                  fill={CHART_COLORS.optimal}
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="priceIndex"
                  name={t("competitors.priceIndexCol")}
                  fill={CHART_COLORS.base}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      {/* Competitor Table + Add Manual Competitor */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
          <CardTitle className="text-sm">
            {t("competitors.tableTitle")}
          </CardTitle>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setShowAdd(!showAdd)}
            className="gap-1.5"
          >
            <Plus className="size-3.5" />
            <span>{t("competitors.addManual")}</span>
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          {showAdd && (
            <div className="space-y-3 rounded-lg border bg-slate-50/80 p-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="space-y-1 text-xs font-medium">
                  <span>{t("competitors.form.name")}</span>
                  <input
                    type="text"
                    dir="auto"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>

                <label className="space-y-1 text-xs font-medium">
                  <span>{t("competitors.form.rating")}</span>
                  <input
                    type="number"
                    min="1"
                    max="5"
                    step="0.1"
                    dir="ltr"
                    value={rating}
                    onChange={(e) => setRating(e.target.value)}
                    className="h-9 w-full rounded-md border border-input bg-card px-3 font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>

                <label className="space-y-1 text-xs font-medium">
                  <span>{t("competitors.priceIndexCol")}</span>
                  <input
                    type="number"
                    min="50"
                    max="200"
                    dir="ltr"
                    value={priceIndex}
                    onChange={(e) => setPriceIndex(e.target.value)}
                    className="h-9 w-full rounded-md border border-input bg-card px-3 font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>

                <label className="space-y-1 text-xs font-medium">
                  <span>{t("competitors.deliveryCol")}</span>
                  <input
                    type="number"
                    min="1"
                    max="14"
                    dir="ltr"
                    value={deliveryDays}
                    onChange={(e) => setDeliveryDays(e.target.value)}
                    className="h-9 w-full rounded-md border border-input bg-card px-3 font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="min-w-0 flex-1 space-y-1 text-xs font-medium">
                  <span>{t("competitors.gapCol")}</span>
                  <input
                    type="text"
                    dir="auto"
                    value={gapNote}
                    onChange={(e) => setGapNote(e.target.value)}
                    className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>

                <label className="mt-5 inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={codOffered}
                    onChange={(e) => setCodOffered(e.target.checked)}
                    className="size-4 accent-brand-blue"
                  />
                  <span>{t("competitors.codCol")}</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowAdd(false)}
                  className="gap-1.5"
                >
                  <X className="size-3.5" />
                  <span>{t("profile.actions.cancel")}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!name.trim()}
                  onClick={handleAdd}
                  className="gap-1.5"
                >
                  <Check className="size-3.5" />
                  <span>{t("profile.actions.save")}</span>
                </Button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full border-collapse text-xs">
              <thead className="bg-secondary/70 text-muted-foreground">
                <tr>
                  <th className="border-b px-3 py-2 text-start font-semibold">
                    {t("competitors.nameCol")}
                  </th>
                  <th className="border-b px-3 py-2 text-start font-semibold">
                    {t("competitors.ratingCol")}
                  </th>
                  <th className="border-b px-3 py-2 text-start font-semibold">
                    {t("competitors.priceIndexCol")}
                  </th>
                  <th className="border-b px-3 py-2 text-start font-semibold">
                    {t("competitors.deliveryCol")}
                  </th>
                  <th className="border-b px-3 py-2 text-start font-semibold">
                    {t("competitors.codCol")}
                  </th>
                  <th className="border-b px-3 py-2 text-start font-semibold">
                    {t("competitors.gapCol")}
                  </th>
                  <th className="border-b px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                <tr className="bg-accent/40 font-medium">
                  <td className="border-b px-3 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-brand-navy">
                        {businessName}
                      </span>
                      <Badge variant="accent" className="text-[10px]">
                        {t("competitors.youTag")}
                      </Badge>
                    </div>
                  </td>
                  <td className="border-b px-3 py-2.5 font-mono" dir="ltr">
                    4.7 ★
                  </td>
                  <td className="border-b px-3 py-2.5 font-mono" dir="ltr">
                    100
                  </td>
                  <td className="border-b px-3 py-2.5 font-mono" dir="ltr">
                    2d
                  </td>
                  <td className="border-b px-3 py-2.5">
                    <Badge
                      variant="outline"
                      className="border-emerald-200 bg-emerald-50 text-emerald-800"
                    >
                      {t("competitors.yes")}
                    </Badge>
                  </td>
                  <td className="border-b px-3 py-2.5 text-muted-foreground">
                    {t("competitors.yourBenchmarkNote")}
                  </td>
                  <td className="border-b px-2 py-2.5" />
                </tr>

                {competitors.map((comp) => (
                  <tr key={comp.competitor_id}>
                    <td className="border-b px-3 py-2.5">
                      <div className="space-y-1">
                        <p className="font-semibold text-foreground">
                          {comp.name}
                        </p>
                        <Badge variant="secondary" className="text-[10px]">
                          {t(`competitors.sources.${comp.source}`)}
                        </Badge>
                      </div>
                    </td>
                    <td className="border-b px-3 py-2.5 font-mono" dir="ltr">
                      <span className="inline-flex items-center gap-1">
                        <Star className="size-3 fill-amber-400 text-amber-400" />
                        {comp.rating.toFixed(1)}
                      </span>
                    </td>
                    <td className="border-b px-3 py-2.5 font-mono" dir="ltr">
                      {comp.avg_price_index}
                    </td>
                    <td className="border-b px-3 py-2.5 font-mono" dir="ltr">
                      {comp.delivery_speed_days}d
                    </td>
                    <td className="border-b px-3 py-2.5">
                      <Badge
                        variant="outline"
                        className={
                          comp.cod_offered
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-slate-200 bg-slate-100 text-slate-600"
                        }
                      >
                        {comp.cod_offered
                          ? t("competitors.yes")
                          : t("competitors.no")}
                      </Badge>
                    </td>
                    <td className="max-w-xs border-b px-3 py-2.5 text-muted-foreground">
                      {comp.gap_insight[locale]}
                    </td>
                    <td className="border-b px-2 py-2.5">
                      {comp.source === "manual" && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => removeCompetitor(comp.competitor_id)}
                          aria-label={t("competitors.removeCompetitor")}
                          className="size-7 text-muted-foreground hover:text-rose-600"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
