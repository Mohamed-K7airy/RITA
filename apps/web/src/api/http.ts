import type { ApiFieldError } from "@/api/types";

export const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) || "/api/v1";

export class ApiError extends Error {
  status: number;
  details?: ApiFieldError[];

  constructor(message: string, status: number, details?: ApiFieldError[]) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

interface Envelope<T> {
  status: "success" | "error" | "fail";
  data: T;
  message?: string;
  details?: ApiFieldError[];
}

export interface ApiFetchOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  isFormData?: boolean;
  signal?: AbortSignal;
  skipRefresh?: boolean;
  headers?: Record<string, string>;
}

let refreshInFlight: Promise<boolean> | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

async function performSingleFlightRefresh(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
          method: "POST",
          credentials: "include",
          headers: { "X-Rita-Client": "web" },
        });
        return res.ok;
      } catch {
        return false;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

async function parseJsonSafe(res: Response): Promise<unknown> {
  if (res.status === 204 || res.status === 205) return null;
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { message: text };
  }
}

export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const {
    method = "GET",
    body,
    isFormData = false,
    signal,
    skipRefresh = false,
    headers: extraHeaders,
  } = options;

  const headers: Record<string, string> = { ...extraHeaders };
  const isUnsafe = method !== "GET";
  if (isUnsafe) {
    headers["X-Rita-Client"] = "web";
  }
  if (body !== undefined && !isFormData && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method,
    credentials: "include",
    headers,
    signal,
    body:
      body === undefined
        ? undefined
        : isFormData || body instanceof FormData
          ? (body as FormData)
          : JSON.stringify(body),
  });

  // Single-flight silent refresh on expired access token (401)
  const isAuthEndpoint =
    path.startsWith("/auth/login") ||
    path.startsWith("/auth/register") ||
    path.startsWith("/auth/refresh");

  if (res.status === 401 && !skipRefresh && !isAuthEndpoint) {
    const refreshed = await performSingleFlightRefresh();
    if (refreshed) {
      return apiFetch<T>(path, { ...options, skipRefresh: true });
    }
    onUnauthorizedHandler?.();
  }

  const parsed = (await parseJsonSafe(res)) as Envelope<T> | null;

  if (!res.ok) {
    const message =
      (parsed && typeof parsed === "object" && "message" in parsed && parsed.message) ||
      `Request failed (${res.status})`;
    const details =
      parsed && typeof parsed === "object" && "details" in parsed
        ? parsed.details
        : undefined;
    throw new ApiError(String(message), res.status, details);
  }

  if (parsed && typeof parsed === "object" && "data" in parsed) {
    return parsed.data;
  }
  return parsed as T;
}

export function buildQuery(
  params: Record<string, string | number | boolean | undefined | null>,
): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") {
      qs.set(k, String(v));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : "";
}
