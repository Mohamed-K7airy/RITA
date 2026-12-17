import { fetchEventSource } from "@microsoft/fetch-event-source";
import type { SupportedLocale } from "@/api/types";
import type { TypedSSEEvent } from "@/stream/types";

const KNOWN_SSE_EVENTS = new Set<TypedSSEEvent["event"]>([
  "stage.update",
  "agent.step",
  "profile.patch",
  "engine.result",
  "or.result",
  "plan.ready",
  "text.delta",
  "trust.verified",
  "report.ready",
  "stream.error",
  "stream.done",
]);

function isKnownSSEEvent(name: string): name is TypedSSEEvent["event"] {
  return KNOWN_SSE_EVENTS.has(name as TypedSSEEvent["event"]);
}

export interface SSECallbacks {
  onEvent: (event: TypedSSEEvent, eventId: string) => void;
  onError: (error: Error) => void;
  onClose: () => void;
}

/**
 * Production-hardened Typed SSE Transport (docs/specs/sse_protocol.md).
 * - Guarantees onError fires at most ONCE per stream lifecycle.
 * - Guards JSON.parse against malformed frames without killing the whole stream.
 * - Supports all 11 canonical events including stream.error, plan.ready, report.ready, agent.step.
 */
export async function streamTypedSSE(
  params: {
    baseUrl: string;
    sessionId: string;
    message: string;
    locale: SupportedLocale;
    attachmentIds?: string[];
    resumeEventId?: string;
    signal: AbortSignal;
  },
  callbacks: SSECallbacks,
): Promise<void> {
  let errorReported = false;
  const reportErrorOnce = (err: unknown) => {
    if (errorReported) return;
    errorReported = true;
    callbacks.onError(err instanceof Error ? err : new Error(String(err)));
  };

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Accept-Language": params.locale,
    "X-Rita-Client": "web",
  };
  if (params.resumeEventId) {
    headers["Last-Event-ID"] = params.resumeEventId;
  }

  try {
    await fetchEventSource(
      `${params.baseUrl}/sessions/${encodeURIComponent(params.sessionId)}/stream`,
      {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({
          message: params.message,
          locale: params.locale,
          attachment_ids: params.attachmentIds ?? [],
        }),
        signal: params.signal,
        openWhenHidden: true,
        async onopen(response) {
          if (!response.ok) {
            throw new Error(`SSE HTTP ${response.status}: ${response.statusText}`);
          }
          const ct = response.headers.get("content-type") ?? "";
          if (!ct.includes("text/event-stream")) {
            throw new Error(`Unexpected SSE content-type: ${ct || "none"}`);
          }
        },
        onmessage(msg) {
          if (!msg.event || !msg.data || !isKnownSSEEvent(msg.event)) return;
          try {
            const parsed = JSON.parse(msg.data) as TypedSSEEvent["data"];
            callbacks.onEvent(
              { event: msg.event, data: parsed } as TypedSSEEvent,
              msg.id || `evt_${Date.now()}`,
            );
          } catch {
            // Skip malformed single frame instead of tearing down active stream
          }
        },
        onclose() {
          callbacks.onClose();
        },
        onerror(err) {
          reportErrorOnce(err);
          throw err;
        },
      },
    );
  } catch (err) {
    if (
      params.signal.aborted ||
      (err instanceof DOMException && err.name === "AbortError")
    ) {
      callbacks.onClose();
      return;
    }
    reportErrorOnce(err);
  }
}
