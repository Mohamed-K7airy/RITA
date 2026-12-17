import { useState } from "react";
import { Building2, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { businessApi } from "@/api/services";
import type {
  Bottleneck,
  BusinessNiche,
  BusinessStage,
  SupportedCurrency,
  SupportedLocale,
} from "@/api/types";
import { ErrorAlert } from "@/components/common/FeedbackStates";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, NativeSelect } from "@/components/ui/input";
import {
  BOTTLENECKS,
  BUSINESS_NICHES,
  BUSINESS_STAGES,
  SUPPORTED_CURRENCIES,
} from "@/lib/taxonomy";
import { useAuthStore } from "@/stores/authStore";

export function CreateBusinessDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";
  const orgCurrency =
    useAuthStore((s) => s.organization?.defaultCurrency) ?? "EGP";
  const refreshBusinesses = useAuthStore((s) => s.refreshBusinesses);
  const setActiveBusinessId = useAuthStore((s) => s.setActiveBusinessId);
  const isDemo = useAuthStore((s) => s.isDemo);

  const [name, setName] = useState("");
  const [niche, setNiche] = useState<BusinessNiche>("ecommerce");
  const [stage, setStage] = useState<BusinessStage>("growth");
  const [bottleneck, setBottleneck] = useState<Bottleneck>("high_return_rate");
  const [currency, setCurrency] = useState<SupportedCurrency>(orgCurrency);
  const [country, setCountry] = useState("EG");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      if (isDemo) {
        onOpenChange(false);
        return;
      }
      const created = await businessApi.create({
        name: name.trim(),
        niche,
        country: country.trim().toUpperCase() || "EG",
        baseCurrency: currency,
        locale,
        stage,
        bottleneck,
        channelsUsed: ["acquisition", "retargeting", "whatsapp_reactivation"],
      });
      await refreshBusinesses();
      setActiveBusinessId(created._id);
      setName("");
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create business");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Building2 className="size-4 text-accent-blue" />
            <span>{t("chat.createBusinessBtn")}</span>
          </DialogTitle>
          <DialogDescription>{t("profile.subtitle")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleCreate(e)} className="space-y-3.5">
          {error && <ErrorAlert message={error} />}

          <label className="block space-y-1 text-xs font-medium">
            <span>{t("auth.organizationName")}</span>
            <Input
              dir="auto"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nile Storefront"
              required
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs font-medium">
              <span>{t("getStarted.businessFields.niche")}</span>
              <NativeSelect
                value={niche}
                onChange={(e) => setNiche(e.target.value as BusinessNiche)}
              >
                {BUSINESS_NICHES.map((n) => (
                  <option key={n} value={n}>
                    {t(`taxonomy.niches.${n}`)}
                  </option>
                ))}
              </NativeSelect>
            </label>

            <label className="space-y-1 text-xs font-medium">
              <span>{t("getStarted.businessFields.stage")}</span>
              <NativeSelect
                value={stage}
                onChange={(e) => setStage(e.target.value as BusinessStage)}
              >
                {BUSINESS_STAGES.map((st) => (
                  <option key={st} value={st}>
                    {t(`taxonomy.stages.${st}`)}
                  </option>
                ))}
              </NativeSelect>
            </label>

            <label className="space-y-1 text-xs font-medium">
              <span>{t("getStarted.businessFields.currency")}</span>
              <NativeSelect
                value={currency}
                onChange={(e) =>
                  setCurrency(e.target.value as SupportedCurrency)
                }
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </NativeSelect>
            </label>

            <label className="space-y-1 text-xs font-medium">
              <span>{t("settings.country")}</span>
              <Input
                dir="ltr"
                maxLength={2}
                value={country}
                onChange={(e) => setCountry(e.target.value.toUpperCase())}
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs font-medium">
            <span>Bottleneck</span>
            <NativeSelect
              value={bottleneck}
              onChange={(e) => setBottleneck(e.target.value as Bottleneck)}
            >
              {BOTTLENECKS.map((b) => (
                <option key={b} value={b}>
                  {t(`taxonomy.bottlenecks.${b}`)}
                </option>
              ))}
            </NativeSelect>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={saving || !name.trim()}>
              {saving ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <span>{t("common.create")}</span>
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
