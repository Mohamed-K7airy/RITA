import type { SupportedLocale } from "@/api/contracts";

export interface ApiClientConfig {
  baseUrl: string;
  getLocale: () => SupportedLocale;
}

const DEFAULT_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

export function createApiHeaders(locale: SupportedLocale): HeadersInit {
  return {
    "Content-Type": "application/json",
    "Accept-Language": locale,
  };
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { locale?: SupportedLocale } = {},
): Promise<T> {
  const { locale = "en", headers, ...rest } = options;
  const response = await fetch(`${DEFAULT_BASE_URL}${path}`, {
    ...rest,
    headers: {
      ...createApiHeaders(locale),
      ...headers,
    },
  });

  if (!response.ok) {
    throw new Error(`API ${response.status}: ${response.statusText}`);
  }

  return (await response.json()) as T;
}
