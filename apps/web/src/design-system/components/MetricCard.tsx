import { useTranslation } from "react-i18next";
import type { Fact, SupportedCurrency } from "@/api/contracts";
import { Card, CardContent } from "@/components/ui/card";
import { CurrencyAmount } from "@/design-system/components/CurrencyAmount";
import { ProvenanceBadge } from "@/design-system/components/ProvenanceBadge";

interface MetricCardProps {
  fact: Fact;
  currency: SupportedCurrency;
}

export function MetricCard({ fact, currency }: MetricCardProps) {
  const { t } = useTranslation();
  const labelKey = `profile.facts.${fact.key}`;
  const label = t(labelKey, { defaultValue: fact.key });
  const numericValue = typeof fact.value === "number" ? fact.value : Number(fact.value);
  const isPercent = fact.unit === "ratio";
  const isCurrency =
    fact.unit === "USD" ||
    fact.unit === "EGP" ||
    fact.unit === "SAR" ||
    fact.unit === "AED";

  return (
    <Card className="transition-shadow hover:shadow-sm">
      <CardContent className="flex flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground text-start">
            {label}
          </span>
          <ProvenanceBadge
            type={fact.provenance_type}
            sourceRef={fact.source_ref}
            asOf={fact.as_of}
          />
        </div>

        <div className="text-2xl font-semibold tracking-tight text-foreground">
          {Number.isFinite(numericValue) ? (
            <CurrencyAmount
              value={numericValue}
              kind={isPercent ? "percent" : isCurrency ? "currency" : "number"}
              currency={isCurrency ? (fact.unit as SupportedCurrency) : currency}
              showSign={fact.key === "optimal_uplift_pct"}
            />
          ) : (
            <span>{String(fact.value)}</span>
          )}
        </div>

        <div className="flex items-center justify-between border-t pt-2.5 text-[11px] text-muted-foreground">
          <span className="font-mono tabular-nums" dir="ltr">
            {t("profile.versionLabel", { version: fact.version })}
          </span>
          <span className="tabular-nums">
            {t("profile.confidenceLabel", {
              pct: Math.round(fact.confidence * 100),
            })}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
