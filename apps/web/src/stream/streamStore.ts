import { create } from "zustand";
import type { SupportedLocale } from "@/api/contracts";
import type { UploadedFileMetadata } from "@/api/mocks/mockStreamAdapter";
import type { StageKey } from "@/design-system/components/StagePill";
import { streamSession } from "@/stream/sseClient";
import type {
  EngineResultPayload,
  OrResultPayload,
  ProfilePatchPayload,
  StageUpdatePayload,
  TrustVerifiedPayload,
} from "@/stream/types";
import { useProfileStore } from "@/stores/profileStore";
import { useUiStore } from "@/stores/uiStore";
import { trackEvent } from "@/telemetry/telemetryClient";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  status: "streaming" | "done" | "aborted" | "error";
  errorMessage?: string;
  attachments?: UploadedFileMetadata[];
  trustVerified?: TrustVerifiedPayload;
  latencyMs?: number;
  reportReady?: boolean;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

const STORAGE_KEY = "rita.chat.sessions.v1";

function createEmptySession(): ChatSession {
  const now = new Date().toISOString();
  return {
    id: `ses_${Date.now().toString(36)}`,
    title: "",
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

function loadInitialSessions(): ChatSession[] {
  if (typeof window === "undefined") return [createEmptySession()];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [createEmptySession()];
    const parsed = JSON.parse(raw) as ChatSession[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map((session) => ({
        ...session,
        messages: session.messages.map((msg) =>
          msg.status === "streaming" ? { ...msg, status: "aborted" } : msg,
        ),
      }));
    }
  } catch {
    // Ignore malformed localStorage cache
  }
  return [createEmptySession()];
}

function persistSessions(sessions: ChatSession[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
  } catch {
    // Ignore storage quota errors
  }
}

function normalizeStageKey(step: string): StageKey {
  if (
    step === "diagnostic" ||
    step === "compute" ||
    step === "optimization" ||
    step === "verification"
  ) {
    return step;
  }
  return "ready";
}

interface StreamState {
  sessions: ChatSession[];
  activeSessionId: string;
  isStreaming: boolean;
  activeStage: StageKey;
  stageLabel: { en: string; ar: string } | null;
  lastEventId: string | null;
  abortController: AbortController | null;
  lastError: string | null;
  lastEngineResult: EngineResultPayload | null;
  lastOrResult: OrResultPayload | null;
  latestPatches: ProfilePatchPayload["facts_updated"];

  createSession: () => void;
  selectSession: (sessionId: string) => void;
  deleteSession: (sessionId: string) => void;
  sendMessage: (params: {
    prompt: string;
    locale: SupportedLocale;
    attachments?: UploadedFileMetadata[];
  }) => Promise<void>;
  stopStreaming: () => void;
  retryLastMessage: (locale: SupportedLocale) => Promise<void>;
  clearError: () => void;
}

const initialSessions = loadInitialSessions();
const initialActiveId = initialSessions[0]?.id ?? createEmptySession().id;

export const useStreamStore = create<StreamState>((set, get) => ({
  sessions: initialSessions,
  activeSessionId: initialActiveId,
  isStreaming: false,
  activeStage: "ready",
  stageLabel: null,
  lastEventId: null,
  abortController: null,
  lastError: null,
  lastEngineResult: null,
  lastOrResult: null,
  latestPatches: [],

  createSession: () => {
    get().stopStreaming();
    const fresh = createEmptySession();
    set((state) => {
      const next = [fresh, ...state.sessions];
      persistSessions(next);
      return {
        sessions: next,
        activeSessionId: fresh.id,
        lastError: null,
        activeStage: "ready",
        stageLabel: null,
      };
    });
  },

  selectSession: (sessionId) => {
    if (get().activeSessionId === sessionId) return;
    get().stopStreaming();
    set({
      activeSessionId: sessionId,
      lastError: null,
      activeStage: "ready",
      stageLabel: null,
    });
  },

  deleteSession: (sessionId) => {
    if (get().activeSessionId === sessionId) {
      get().stopStreaming();
    }
    set((state) => {
      const remaining = state.sessions.filter((s) => s.id !== sessionId);
      const next = remaining.length > 0 ? remaining : [createEmptySession()];
      const nextActive =
        state.activeSessionId === sessionId
          ? (next[0]?.id ?? createEmptySession().id)
          : state.activeSessionId;
      persistSessions(next);
      return {
        sessions: next,
        activeSessionId: nextActive,
        lastError: null,
      };
    });
  },

  stopStreaming: () => {
    const wasStreaming = get().isStreaming;
    const controller = get().abortController;
    if (controller) {
      controller.abort();
    }
    if (wasStreaming) {
      const locale: SupportedLocale =
        typeof document !== "undefined" && document.documentElement.lang === "ar"
          ? "ar"
          : "en";
      trackEvent({
        name: "stream_aborted",
        properties: { locale },
      });
    }
    set((state) => {
      const nextSessions = state.sessions.map((session) => {
        if (session.id !== state.activeSessionId) return session;
        return {
          ...session,
          messages: session.messages.map((msg) =>
            msg.status === "streaming" ? { ...msg, status: "aborted" as const } : msg,
          ),
        };
      });
      persistSessions(nextSessions);
      return {
        sessions: nextSessions,
        isStreaming: false,
        abortController: null,
        activeStage: "ready",
        stageLabel: null,
      };
    });
  },

  clearError: () => set({ lastError: null }),

  sendMessage: async ({ prompt, locale, attachments = [] }) => {
    const trimmed = prompt.trim();
    if (!trimmed && attachments.length === 0) return;
    if (get().isStreaming) return;

    const sessionId = get().activeSessionId;
    const now = new Date().toISOString();
    const userMessage: ChatMessage = {
      id: `usr_${Date.now().toString(36)}`,
      role: "user",
      content: trimmed,
      createdAt: now,
      status: "done",
      attachments: attachments.length > 0 ? attachments : undefined,
    };

    const assistantId = `ast_${(Date.now() + 1).toString(36)}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      createdAt: now,
      status: "streaming",
    };

    const controller = new AbortController();

    trackEvent(
      {
        name: "stream_started",
        properties: { locale, has_attachment: attachments.length > 0 },
      },
      assistantId,
    );

    set((state) => {
      const nextSessions = state.sessions.map((session) => {
        if (session.id !== sessionId) return session;
        const derivedTitle =
          session.title || trimmed.slice(0, 48) || attachments[0]?.name || "";
        return {
          ...session,
          title: derivedTitle,
          updatedAt: now,
          messages: [...session.messages, userMessage, assistantPlaceholder],
        };
      });
      persistSessions(nextSessions);
      return {
        sessions: nextSessions,
        isStreaming: true,
        abortController: controller,
        lastError: null,
        activeStage: "diagnostic",
        stageLabel: null,
      };
    });

    const updateAssistantMessage = (
      updater: (msg: ChatMessage) => ChatMessage,
    ) => {
      set((state) => {
        const nextSessions = state.sessions.map((session) => {
          if (session.id !== sessionId) return session;
          return {
            ...session,
            updatedAt: new Date().toISOString(),
            messages: session.messages.map((msg) =>
              msg.id === assistantId ? updater(msg) : msg,
            ),
          };
        });
        return { sessions: nextSessions };
      });
    };

    await streamSession(
      {
        sessionId,
        prompt: trimmed,
        locale,
        attachmentIds: attachments.map((a) => a.id),
        lastEventId: get().lastEventId ?? undefined,
        signal: controller.signal,
      },
      {
        onEvent: (evt, eventId) => {
          set({ lastEventId: eventId });
          switch (evt.event) {
            case "stage.update": {
              const stageData: StageUpdatePayload = evt.data;
              set({
                activeStage: normalizeStageKey(stageData.step),
                stageLabel: {
                  en: stageData.label_en,
                  ar: stageData.label_ar,
                },
              });
              break;
            }
            case "profile.patch": {
              set((state) => ({
                latestPatches: [
                  ...state.latestPatches,
                  ...evt.data.facts_updated,
                ],
              }));
              useProfileStore
                .getState()
                .applyStreamPatch(evt.data.facts_updated);
              useUiStore.getState().markTabUpdated("profile", true);
              break;
            }
            case "engine.result": {
              set({ lastEngineResult: evt.data });
              useUiStore.getState().markTabUpdated("simulator", true);
              break;
            }
            case "or.result": {
              set({ lastOrResult: evt.data });
              useUiStore.getState().markTabUpdated("simulator", true);
              useUiStore.getState().markTabUpdated("plan", true);
              break;
            }
            case "text.delta": {
              updateAssistantMessage((msg) => ({
                ...msg,
                content: msg.content + evt.data.delta,
              }));
              break;
            }
            case "trust.verified": {
              updateAssistantMessage((msg) => ({
                ...msg,
                trustVerified: evt.data,
              }));
              break;
            }
            case "stream.done": {
              updateAssistantMessage((msg) => ({
                ...msg,
                status: "done",
                latencyMs: evt.data.latency_ms,
                reportReady: evt.data.report_ready,
              }));
              trackEvent(
                {
                  name: "stream_completed",
                  properties: { locale, report_ready: evt.data.report_ready },
                },
                evt.data.message_id,
              );
              if (evt.data.report_ready) {
                useUiStore.getState().markTabUpdated("reports", true);
              }
              break;
            }
          }
        },
        onError: (error) => {
          updateAssistantMessage((msg) => ({
            ...msg,
            status: "error",
            errorMessage: error.message,
          }));
          set((state) => {
            persistSessions(state.sessions);
            return {
              isStreaming: false,
              abortController: null,
              lastError: error.message,
              activeStage: "ready",
              stageLabel: null,
            };
          });
        },
        onClose: () => {
          set((state) => {
            const nextSessions = state.sessions.map((session) => {
              if (session.id !== sessionId) return session;
              return {
                ...session,
                messages: session.messages.map((msg) =>
                  msg.id === assistantId && msg.status === "streaming"
                    ? { ...msg, status: "done" as const }
                    : msg,
                ),
              };
            });
            persistSessions(nextSessions);
            return {
              sessions: nextSessions,
              isStreaming: false,
              abortController: null,
              activeStage: "ready",
              stageLabel: null,
            };
          });
        },
      },
    );
  },

  retryLastMessage: async (locale) => {
    const active = get().sessions.find((s) => s.id === get().activeSessionId);
    if (!active) return;
    const lastUser = [...active.messages]
      .reverse()
      .find((m) => m.role === "user");
    if (!lastUser) return;

    // Remove the trailing failed assistant message before retrying
    set((state) => {
      const nextSessions = state.sessions.map((session) => {
        if (session.id !== active.id) return session;
        const last = session.messages[session.messages.length - 1];
        const trimmedMessages =
          last?.role === "assistant" && last.status === "error"
            ? session.messages.slice(0, -1)
            : session.messages;
        return { ...session, messages: trimmedMessages };
      });
      persistSessions(nextSessions);
      return { sessions: nextSessions, lastError: null };
    });

    await get().sendMessage({
      prompt: lastUser.content,
      locale,
      attachments: lastUser.attachments,
    });
  },
}));
