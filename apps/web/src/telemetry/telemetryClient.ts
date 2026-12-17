import { useConsentStore } from "@/stores/consentStore";
import type { TelemetryEvent } from "@/telemetry/types";

const DEDUP_WINDOW_MS = 1_200;
const recentEvents = new Map<string, number>();

const TELEMETRY_ENDPOINT = import.meta.env.VITE_TELEMETRY_ENDPOINT as
  | string
  | undefined;

function buildDedupKey(event: TelemetryEvent, dedupId?: string): string {
  if (dedupId) return `${event.name}:${dedupId}`;
  return `${event.name}:${JSON.stringify(event.properties)}`;
}

function isDuplicate(key: string, now: number): boolean {
  const previous = recentEvents.get(key);
  if (previous !== undefined && now - previous < DEDUP_WINDOW_MS) {
    return true;
  }
  recentEvents.set(key, now);

  // Keep map bounded without leaking memory
  if (recentEvents.size > 100) {
    for (const [k, ts] of recentEvents.entries()) {
      if (now - ts >= DEDUP_WINDOW_MS) {
        recentEvents.delete(k);
      }
    }
  }
  return false;
}

/**
 * Privacy-first, deduplicated telemetry dispatcher.
 * - Strictly requires explicit opt-in consent (`consent === "accepted"`).
 * - Suppresses duplicate calls within DEDUP_WINDOW_MS (StrictMode / double-click safe).
 * - Dispatches only when VITE_TELEMETRY_ENDPOINT is configured; otherwise clean no-op.
 * Returns true if the event passed consent & dedup checks, false otherwise.
 */
export function trackEvent(event: TelemetryEvent, dedupId?: string): boolean {
  const consent = useConsentStore.getState().status;
  if (consent !== "accepted") {
    return false;
  }

  const now = Date.now();
  const key = buildDedupKey(event, dedupId);
  if (isDuplicate(key, now)) {
    return false;
  }

  if (!TELEMETRY_ENDPOINT) {
    return true;
  }

  const payload = JSON.stringify({
    event: event.name,
    properties: event.properties,
    timestamp: new Date(now).toISOString(),
  });

  try {
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([payload], { type: "application/json" });
      navigator.sendBeacon(TELEMETRY_ENDPOINT, blob);
    } else if (typeof fetch === "function") {
      void fetch(TELEMETRY_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true,
      });
    }
  } catch {
    // Telemetry transport errors must never disrupt user workflows
  }

  return true;
}

export function clearTelemetryDedupCache(): void {
  recentEvents.clear();
}
