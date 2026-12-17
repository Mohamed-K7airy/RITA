import { fetchEventSource } from "@microsoft/fetch-event-source";
import type { SupportedLocale } from "@/api/contracts";
import {
  runMockSSEStream,
  type StreamCallbacks,
} from "@/api/mocks/mockStreamAdapter";
import type { TypedSSEEvent } from "@/stream/types";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";
const USE_REAL_API = import.meta.env.VITE_USE_REAL_API === "true";

export interface StreamSessionOptions {
  sessionId: string;
  prompt: string;
  locale: SupportedLocale;
  attachmentIds: string[];
  lastEventId?: string;
  signal: AbortSignal;
}

const KNOWN_EVENTS = new Set<TypedSSEEvent["event"]>([
  "stage.update",
  "profile.patch",
  "engine.result",
  "or.result",
  "text.delta",
  "trust.verified",
  "stream.done",
]);

function isKnownEvent(name: string): name is TypedSSEEvent["event"] {
  return KNOWN_EVENTS.has(name as TypedSSEEvent["event"]);
}

/**
 * Typed Multi-Channel SSE client (Rita_Tech_Document.md §5.1).
 * Uses @microsoft/fetch-event-source for POST /api/v1/sessions/{id}/stream
 * with AbortController cancellation and Last-Event-ID resumption.
 */
export async function streamSession(
  options: StreamSessionOptions,
  callbacks: StreamCallbacks,
): Promise<void> {
  if (!USE_REAL_API) {
    await runMockSSEStream(
      {
        prompt: options.prompt,
        locale: options.locale,
        hasAttachment: options.attachmentIds.length > 0,
      },
      options.signal,
      callbacks,
    );
    return;
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Accept-Language": options.locale,
  };
  if (options.lastEventId) {
    headers["Last-Event-ID"] = options.lastEventId;
  }

  try {
    await fetchEventSource(
      `${API_BASE_URL}/api/v1/sessions/${encodeURIComponent(options.sessionId)}/stream`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          message: options.prompt,
          locale: options.locale,
          attachment_ids: options.attachmentIds,
        }),
        signal: options.signal,
        openWhenHidden: true,
        async onopen(response) {
          if (!response.ok) {
            throw new Error(`SSE HTTP ${response.status}: ${response.statusText}`);
          }
        },
        onmessage(msg) {
          if (!msg.event || !msg.data || !isKnownEvent(msg.event)) {
            return;
          }
          const parsed = JSON.parse(msg.data) as TypedSSEEvent["data"];
          callbacks.onEvent(
            { event: msg.event, data: parsed } as TypedSSEEvent,
            msg.id || `evt_${Date.now()}`,
          );
        },
        onclose() {
          callbacks.onClose();
        },
        onerror(err) {
          callbacks.onError(
            err instanceof Error ? err : new Error("SSE connection error"),
          );
          throw err;
        },
      },
    );
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      callbacks.onClose();
      return;
    }
    callbacks.onError(
      err instanceof Error ? err : new Error("Failed to stream session"),
    );
  }
}
