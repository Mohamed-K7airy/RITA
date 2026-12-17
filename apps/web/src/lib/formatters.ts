import type { SupportedCurrency, SupportedLocale } from "@/api/types";

function getIntlLocale(locale: SupportedLocale): string {
  return locale === "ar" ? "ar-EG-u-nu-latn" : "en-US";
}

/** Parse backend Decimal128 string or number safely */
export function parseDecimal(value: string | number | null | undefined, fallback = 0): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
  if (typeof value !== "string" || value.trim() === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Serialize numeric input to canonical Decimal string for Rita-Backend */
export function toDecimalString(value: number | string, decimals = 2): string {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return (0).toFixed(decimals);
  return num.toFixed(decimals);
}

export function formatCurrency(
  amount: number | string,
  currency: SupportedCurrency,
  locale: SupportedLocale,
): string {
  const num = parseDecimal(amount);
  const isWhole = Math.abs(num % 1) < 1e-6;
  return new Intl.NumberFormat(getIntlLocale(locale), {
    style: "currency",
    currency,
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: isWhole ? 0 : 2,
  }).format(num);
}

export function formatPercent(
  ratio: number | string,
  locale: SupportedLocale,
  digits = 1,
): string {
  const num = parseDecimal(ratio);
  return new Intl.NumberFormat(getIntlLocale(locale), {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(num);
}

export function formatNumber(
  value: number | string,
  locale: SupportedLocale,
  maximumFractionDigits = 2,
): string {
  const num = parseDecimal(value);
  return new Intl.NumberFormat(getIntlLocale(locale), {
    maximumFractionDigits,
  }).format(num);
}

export function formatSafeDate(
  iso: string | Date | null | undefined,
  locale: SupportedLocale,
  options: Intl.DateTimeFormatOptions = { dateStyle: "medium" },
): string {
  if (!iso) return "—";
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(getIntlLocale(locale), options).format(date);
}
