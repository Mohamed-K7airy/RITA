import { useTranslation } from "react-i18next";
import type { SupportedCurrency, SupportedLocale } from "@/api/contracts";
import { formatCurrency, formatNumber, formatPercent } from "@/i18n/formatters";
import { cn } from "@/lib/utils";

interface CurrencyAmountProps {
  value: number;
  kind?: "currency" | "percent" | "number";
  currency?: SupportedCurrency;
  showSign?: boolean;
  className?: string;
}

export function CurrencyAmount({
  value,
  kind = "currency",
  currency = "USD",
  showSign = false,
  className,
}: CurrencyAmountProps) {
  const { i18n } = useTranslation();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";

  let formatted: string;
  if (kind === "percent") {
    formatted = formatPercent(value, locale);
  } else if (kind === "number") {
    formatted = formatNumber(value, locale);
  } else {
    formatted = formatCurrency(value, currency, locale);
  }

  const prefix = showSign && value > 0 ? "+" : "";

  return (
    <span
      dir="ltr"
      className={cn(
        "bidi-isolate inline-block font-mono tabular-nums tracking-tight",
        className,
      )}
    >
      {prefix}
      {formatted}
    </span>
  );
}
