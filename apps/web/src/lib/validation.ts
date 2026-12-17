/** Strict numeric validation that rejects empty / whitespace strings (never treats "" as 0) */
export function parseStrictNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

export function isNonNegativeNumber(raw: string): number | null {
  const num = parseStrictNumber(raw);
  if (num === null || num < 0) return null;
  return num;
}

export function isPercent0To100(raw: string): number | null {
  const num = parseStrictNumber(raw);
  if (num === null || num < 0 || num > 100) return null;
  return num;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export const ALLOWED_SALES_EXTENSIONS = [".csv", ".xlsx"] as const;
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export function validateSalesFile(file: File): "invalid_type" | "too_large" | null {
  const lower = file.name.toLowerCase();
  const validExt = ALLOWED_SALES_EXTENSIONS.some((ext) => lower.endsWith(ext));
  if (!validExt) return "invalid_type";
  if (file.size > MAX_UPLOAD_BYTES) return "too_large";
  return null;
}
