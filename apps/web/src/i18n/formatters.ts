import type { SupportedCurrency, SupportedLocale } from "@/api/contracts";

function getIntlLocale(locale: SupportedLocale): string {
  return locale === "ar" ? "ar-EG-u-nu-latn" : "en-US";
}

export function formatCurrency(
  amount: number,
  currency: SupportedCurrency,
  locale: SupportedLocale,
): string {
  return new Intl.NumberFormat(getIntlLocale(locale), {
    style: "currency",
    currency,
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(amount);
}

export function formatPercent(
  ratio: number,
  locale: SupportedLocale,
  digits = 1,
): string {
  return new Intl.NumberFormat(getIntlLocale(locale), {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(ratio);
}

export function formatNumber(
  value: number,
  locale: SupportedLocale,
  maximumFractionDigits = 2,
): string {
  return new Intl.NumberFormat(getIntlLocale(locale), {
    maximumFractionDigits,
  }).format(value);
}
