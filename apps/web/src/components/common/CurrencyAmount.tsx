import { useTranslation } from "react-i18next";
import type { SupportedCurrency, SupportedLocale } from "@/api/types";
import {
  formatCurrency,
  formatNumber,
  formatPercent,
  parseDecimal,
} from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface CurrencyAmountProps {
  value: number | string;
  kind?: "currency" | "percent" | "number";
  currency?: SupportedCurrency;
  locale?: SupportedLocale;
  showSign?: boolean;
  colorBySign?: boolean;
  className?: string;
}

export function CurrencyAmount({
  value,
  kind = "currency",
  currency = "EGP",
  locale: forcedLocale,
  showSign = false,
  colorBySign = false,
  className,
}: CurrencyAmountProps) {
  const { i18n } = useTranslation();
  const locale: SupportedLocale =
    forcedLocale ?? (i18n.language === "ar" ? "ar" : "en");
  const num = parseDecimal(value);

  const formatted =
    kind === "percent"
      ? formatPercent(num, locale)
      : kind === "number"
        ? formatNumber(num, locale)
        : formatCurrency(num, currency, locale);

  const prefix = showSign && num > 0 ? "+" : "";
  const signClass = colorBySign
    ? num < 0
      ? "text-rose-500"
      : num > 0
        ? "text-emerald-500"
        : "text-foreground"
    : "";

  return (
    <span
      dir="ltr"
      className={cn(
        "bidi-isolate inline-block font-mono tabular-nums tracking-tight",
        signClass,
        className,
      )}
    >
      {prefix}
      {formatted}
    </span>
  );
}
