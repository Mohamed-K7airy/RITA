import { useState } from "react";
import { Check, Coins, Pencil, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Fact, ProvenanceType, SupportedCurrency } from "@/api/contracts";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CurrencyAmount } from "@/design-system/components/CurrencyAmount";
import { ProvenanceBadge } from "@/design-system/components/ProvenanceBadge";
import { useProfileStore } from "@/stores/profileStore";
import { useUiStore } from "@/stores/uiStore";

interface EditableFactCardProps {
  fact: Fact;
  currency: SupportedCurrency;
}

function EditableFactCard({ fact, currency }: EditableFactCardProps) {
  const { t } = useTranslation();
  const isSaving = useProfileStore((s) => s.isSaving);
  const updateFact = useProfileStore((s) => s.updateFact);

  const isPercent = fact.unit === "ratio";
  const isCurrency =
    fact.unit === "USD" ||
    fact.unit === "EGP" ||
    fact.unit === "SAR" ||
    fact.unit === "AED";

  const numericValue =
    typeof fact.value === "number" ? fact.value : Number(fact.value);

  const [isEditing, setIsEditing] = useState(false);
  const [rawInput, setRawInput] = useState(
    isPercent ? String(Number((numericValue * 100).toFixed(1))) : String(numericValue),
  );
  const [provenance, setProvenance] = useState<ProvenanceType>(
    fact.provenance_type === "estimated" ? "estimated" : "user_data",
  );
  const [error, setError] = useState<string | null>(null);

  const handleOpenEdit = () => {
    setRawInput(
      isPercent
        ? String(Number((numericValue * 100).toFixed(1)))
        : String(numericValue),
    );
    setProvenance(
      fact.provenance_type === "estimated" ? "estimated" : "user_data",
    );
    setError(null);
    setIsEditing(true);
  };

  const handleSave = async () => {
    const parsed = Number(rawInput);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setError(t("profile.validation.positiveNumber"));
      return;
    }
    if (isPercent && parsed > 100) {
      setError(t("profile.validation.percentRange"));
      return;
    }

    const storedValue = isPercent ? Number((parsed / 100).toFixed(4)) : parsed;
    await updateFact(fact.fact_id, {
      value: storedValue,
      provenance_type: provenance,
    });
    setIsEditing(false);
  };

  const label = t(`profile.facts.${fact.key}`, { defaultValue: fact.key });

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

        {isEditing ? (
          <div className="space-y-2.5 text-start">
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                step={isPercent ? "0.1" : "any"}
                min="0"
                max={isPercent ? "100" : undefined}
                dir="ltr"
                value={rawInput}
                onChange={(e) => setRawInput(e.target.value)}
                className="h-8 w-full rounded-md border border-input bg-background px-2.5 font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
              />
              {isPercent && (
                <span className="font-mono text-xs text-muted-foreground">%</span>
              )}
            </div>

            <select
              value={provenance}
              onChange={(e) => setProvenance(e.target.value as ProvenanceType)}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="user_data">{t("provenance.user_data")}</option>
              <option value="estimated">{t("provenance.estimated")}</option>
            </select>

            {error && <p className="text-[11px] text-rose-600">{error}</p>}

            <div className="flex items-center justify-end gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsEditing(false)}
                disabled={isSaving}
                className="h-7 px-2 text-xs"
              >
                <X className="size-3.5" />
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => void handleSave()}
                disabled={isSaving}
                className="h-7 px-2.5 text-xs"
              >
                <Check className="size-3.5" />
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-baseline justify-between gap-2">
            <div className="text-2xl font-semibold tracking-tight text-foreground">
              {Number.isFinite(numericValue) ? (
                <CurrencyAmount
                  value={numericValue}
                  kind={isPercent ? "percent" : isCurrency ? "currency" : "number"}
                  currency={
                    isCurrency ? (fact.unit as SupportedCurrency) : currency
                  }
                  showSign={fact.key === "optimal_uplift_pct"}
                />
              ) : (
                <span>{String(fact.value)}</span>
              )}
            </div>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleOpenEdit}
              aria-label={t("profile.actions.editFact", { label })}
              className="size-7 text-muted-foreground hover:text-foreground"
            >
              <Pencil className="size-3.5" />
            </Button>
          </div>
        )}

        <div className="flex items-center justify-between border-t pt-2.5 text-[11px] text-muted-foreground">
          <span className="font-mono tabular-nums" dir="ltr">
            {t("profile.versionLabel", { version: fact.version })} · {fact.as_of}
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

export function FinancialFactsSection() {
  const { t } = useTranslation();
  const facts = useProfileStore((s) => s.profile.facts);
  const currency = useUiStore((s) => s.currency);

  return (
    <section className="space-y-3 text-start">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Coins className="size-4 text-brand-blue" />
          <h3 className="text-sm font-semibold text-foreground">
            {t("profile.financials.title")}
          </h3>
        </div>
        <span className="text-xs text-muted-foreground">
          {t("profile.financials.note")}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {facts.map((fact) => (
          <EditableFactCard
            key={fact.fact_id}
            fact={fact}
            currency={currency}
          />
        ))}
      </div>
    </section>
  );
}
