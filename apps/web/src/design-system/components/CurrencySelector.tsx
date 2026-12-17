import { useTranslation } from "react-i18next";
import type { SupportedCurrency } from "@/api/contracts";
import { SUPPORTED_CURRENCIES } from "@/design-system/tokens";
import { useUiStore } from "@/stores/uiStore";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function CurrencySelector() {
  const { t, i18n } = useTranslation();
  const currency = useUiStore((s) => s.currency);
  const setCurrency = useUiStore((s) => s.setCurrency);
  const dir = i18n.language === "ar" ? "rtl" : "ltr";

  return (
    <Select
      dir={dir}
      value={currency}
      onValueChange={(value) => setCurrency(value as SupportedCurrency)}
    >
      <SelectTrigger
        aria-label={t("currency.label")}
        className="h-8 w-auto min-w-[92px] whitespace-nowrap text-xs sm:min-w-[128px]"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {SUPPORTED_CURRENCIES.map((code) => (
          <SelectItem key={code} value={code}>
            {t(`currency.${code}`)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
