import { SlidersHorizontal } from "lucide-react";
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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/design-system/components/EmptyState";
import { CHART_COLORS } from "@/design-system/tokens";
import { formatCurrency } from "@/i18n/formatters";
import { useUiStore } from "@/stores/uiStore";

const PREVIEW_ALLOCATIONS = [
  { key: "meta", current: 1400, optimal: 950 },
  { key: "retarget", current: 600, optimal: 1150 },
  { key: "whatsapp", current: 400, optimal: 900 },
] as const;

export function SimulatorPlaceholder() {
  const { t, i18n } = useTranslation();
  const currency = useUiStore((s) => s.currency);
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";

  const chartData = PREVIEW_ALLOCATIONS.map((item) => ({
    channel: t(`simulator.channels.${item.key}`),
    current: item.current,
    optimal: item.optimal,
  }));

  return (
    <div className="space-y-5 text-start">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-foreground">
          {t("simulator.title")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t("simulator.subtitle")}
        </p>
      </div>

      <EmptyState
        icon={SlidersHorizontal}
        title={t("simulator.emptyTitle")}
        description={t("simulator.emptyDescription")}
        tag={t("simulator.sprintTag")}
      />

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
          <CardTitle className="text-sm">
            {t("simulator.chartPreviewTitle")}
          </CardTitle>
          <Badge variant="accent">{t("simulator.upliftBadge")}</Badge>
        </CardHeader>
        <CardContent className="min-w-0">
          <div className="h-52 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="channel" tick={{ fontSize: 12 }} />
                <YAxis
                  tick={{ fontSize: 11 }}
                  tickFormatter={(val: number) =>
                    formatCurrency(val, currency, locale)
                  }
                />
                <Tooltip
                  formatter={(value) =>
                    formatCurrency(Number(value), currency, locale)
                  }
                />
                <Bar
                  dataKey="current"
                  name={t("simulator.currentLabel")}
                  fill={CHART_COLORS.current}
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="optimal"
                  name={t("simulator.optimalLabel")}
                  fill={CHART_COLORS.optimal}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
