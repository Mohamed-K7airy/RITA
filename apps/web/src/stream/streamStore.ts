import { create } from "zustand";
import { chatApi } from "@/api/services";
import {
  getSocket,
  joinConversationRoom,
  leaveConversationRoom,
  type StreamChunkEvent,
  type StreamDoneEvent,
  type StreamErrorEvent,
  type StreamStartEvent,
} from "@/api/socket";
import type { ChatMessage, Conversation, SupportedLocale } from "@/api/types";
import { safeGetStorage, safeRemoveStorage, safeSetStorage } from "@/lib/storage";
import { createUuid } from "@/lib/utils";
import { streamTypedSSE } from "@/stream/sseTransport";
import type { ChatMode, StreamStageItem } from "@/stream/types";

const SSE_API_URL = (import.meta.env.VITE_SSE_API_URL as string | undefined) || "";
const IS_TEST_ENV = import.meta.env.MODE === "test";
const ACTIVE_CONV_PREFIX = "rita.activeConversationId.";
let lastBusinessId: string | null = null;

function persistActiveConversation(businessId: string | null, conversationId: string | null) {
  if (businessId) {
    lastBusinessId = businessId;
    if (conversationId) {
      safeSetStorage(`${ACTIVE_CONV_PREFIX}${businessId}`, conversationId);
    } else {
      safeRemoveStorage(`${ACTIVE_CONV_PREFIX}${businessId}`);
    }
  }
  if (typeof window !== "undefined" && window.location?.pathname?.startsWith("/app/chat")) {
    const url = new URL(window.location.href);
    if (conversationId) {
      url.searchParams.set("chat", conversationId);
    } else {
      url.searchParams.delete("chat");
    }
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  }
}

function readSavedConversation(businessId: string): string | null {
  if (typeof window !== "undefined") {
    const fromUrl = new URLSearchParams(window.location.search).get("chat");
    if (fromUrl) return fromUrl;
  }
  return safeGetStorage(`${ACTIVE_CONV_PREFIX}${businessId}`);
}

let revealTimer: number | null = null;
let revealTargetMessageId: string | null = null;

function stopRevealAnimation() {
  if (revealTimer !== null && typeof window !== "undefined") {
    window.clearInterval(revealTimer);
    revealTimer = null;
  }
  revealTargetMessageId = null;
}

/**
 * Smoothly reveals a Trust-Gate-verified assistant message word-by-word so the
 * user experiences live 60fps streaming while never exposing unverified numbers.
 */
function startSmoothReveal({
  conversationId,
  finalMessage,
  placeholderId,
  tempUserId,
  finalUserMessage,
  set,
  get,
}: {
  conversationId: string;
  finalMessage: ChatMessage;
  placeholderId: string | null;
  tempUserId?: string;
  finalUserMessage?: ChatMessage;
  set: (
    partial:
      | Partial<StreamStoreState>
      | ((state: StreamStoreState) => Partial<StreamStoreState>),
  ) => void;
  get: () => StreamStoreState;
}) {
  const fullText = finalMessage.content || "";
  const alreadyRevealingSame = revealTargetMessageId === finalMessage._id;
  if (alreadyRevealingSame) return;

  const commitFinal = () => {
    stopRevealAnimation();
    set((state) => {
      const list = state.messagesByConversation[conversationId] ?? [];
      const idx = list.findIndex(
        (m) =>
          m._id === finalMessage._id ||
          (placeholderId && m._id === placeholderId) ||
          (state.streamingMessageId && m._id === state.streamingMessageId),
      );
      const mapped = list.map((m) =>
        tempUserId && finalUserMessage && m._id === tempUserId ? finalUserMessage : m,
      );
      const nextList =
        idx >= 0
          ? mapped.map((m, i) => (i === idx ? { ...finalMessage, status: "completed" as const } : m))
          : [...mapped, { ...finalMessage, status: "completed" as const }];
      const seen = new Set<string>();
      const deduped = nextList.filter((m) => {
        if (seen.has(m._id)) return false;
        seen.add(m._id);
        return true;
      });
      return {
        isStreaming: false,
        activeTurnId: null,
        streamingMessageId: null,
        abortController: null,
        pipelineSteps: [
          {
            step: "diagnostic",
            status: "completed",
            labelEn: "Context & facts verified",
            labelAr: "تم التحقق من السياق والحقائق",
          },
          {
            step: "report",
            status: "completed",
            labelEn: "Response verified via Trust Gate",
            labelAr: "تم التحقق من الإجابة عبر بوابة الثقة",
            latencyMs: finalMessage.usage?.latencyMs,
          },
        ],
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: deduped,
        },
      };
    });
  };

  if (IS_TEST_ENV || typeof window === "undefined" || fullText.length === 0) {
    commitFinal();
    return;
  }

  stopRevealAnimation();
  revealTargetMessageId = finalMessage._id;

  const tokens = fullText.split(/(\s+)/).filter((t) => t.length > 0);
  // 1 word (+ trailing space) per tick for short/medium replies so it streams visibly,
  // smoothly scaled for long markdown tables so total reveal stays around ~2.0–2.4s max.
  const maxDurationMs = 2400;
  const tickMs = tokens.length <= 120 ? 32 : 22;
  const maxTicks = Math.max(1, Math.floor(maxDurationMs / tickMs));
  const tokensPerTick =
    tokens.length <= 120 ? 2 : Math.max(2, Math.ceil(tokens.length / maxTicks));
  let cursor = 0;

  // Bind final message id & start streaming from the very first word immediately
  set((state) => {
    const list = state.messagesByConversation[conversationId] ?? [];
    const idx = list.findIndex(
      (m) =>
        m._id === finalMessage._id ||
        (placeholderId && m._id === placeholderId) ||
        (state.streamingMessageId && m._id === state.streamingMessageId),
    );
    const mapped = list.map((m) =>
      tempUserId && finalUserMessage && m._id === tempUserId ? finalUserMessage : m,
    );
    const starter: ChatMessage = {
      ...finalMessage,
      content: tokens.slice(0, tokensPerTick).join(""),
      status: "streaming",
    };
    cursor = tokensPerTick;
    const nextList =
      idx >= 0 ? mapped.map((m, i) => (i === idx ? starter : m)) : [...mapped, starter];
    return {
      isStreaming: true,
      streamingMessageId: finalMessage._id,
      messagesByConversation: {
        ...state.messagesByConversation,
        [conversationId]: nextList,
      },
    };
  });

  if (cursor >= tokens.length) {
    commitFinal();
    return;
  }

  revealTimer = window.setInterval(() => {
    if (get().activeConversationId !== conversationId) {
      stopRevealAnimation();
      return;
    }
    cursor = Math.min(tokens.length, cursor + tokensPerTick);
    const partial = tokens.slice(0, cursor).join("");
    if (cursor >= tokens.length) {
      commitFinal();
      return;
    }
    set((state) => {
      const list = state.messagesByConversation[conversationId] ?? [];
      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: list.map((m) =>
            m._id === finalMessage._id
              ? { ...m, content: partial, status: "streaming" as const }
              : m,
          ),
        },
      };
    });
  }, tickMs);
}

/**
 * 60fps RAF Token Buffer:
 * Batches incoming Socket.IO / SSE chunks and flushes at most once per animation frame
 * so rapid token streaming never causes React render thrashing.
 */
class RafChunkBuffer {
  private pending = "";
  private rafId: number | null = null;
  private onFlush: ((delta: string) => void) | null = null;

  configure(cb: (delta: string) => void) {
    this.onFlush = cb;
  }

  push(chunk: string) {
    if (!chunk) return;
    this.pending += chunk;
    if (this.rafId !== null) return;

    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      this.rafId = window.requestAnimationFrame(() => this.flushNow());
    } else {
      this.flushNow();
    }
  }

  flushNow() {
    if (this.rafId !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (!this.pending) return;
    const chunk = this.pending;
    this.pending = "";
    this.onFlush?.(chunk);
  }

  clear() {
    if (this.rafId !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.pending = "";
  }
}

const tokenBuffer = new RafChunkBuffer();
let socketBound = false;

interface StreamStoreState {
  conversations: Conversation[];
  activeConversationId: string | null;
  messagesByConversation: Record<string, ChatMessage[]>;
  isLoadingList: boolean;
  isLoadingMessages: boolean;
  isStreaming: boolean;
  mode: ChatMode;
  activeTurnId: string | null;
  streamingMessageId: string | null;
  abortController: AbortController | null;
  pipelineSteps: StreamStageItem[];
  lastError: string | null;
  socketConnected: boolean;

  setMode: (mode: ChatMode) => void;
  clearError: () => void;
  bindSocketListeners: () => void;
  loadConversations: (businessId: string) => Promise<void>;
  selectConversation: (businessId: string, conversationId: string) => Promise<void>;
  startNewChat: () => void;
  deleteConversation: (businessId: string, conversationId: string) => Promise<void>;
  sendMessage: (params: {
    businessId: string;
    prompt: string;
    locale: SupportedLocale;
    skipAppendUser?: boolean;
  }) => Promise<void>;
  stopStreaming: () => void;
  retryLastFailed: (businessId: string, locale: SupportedLocale) => Promise<void>;
  editMessageAndResend: (params: {
    businessId: string;
    messageId: string;
    content: string;
    locale: SupportedLocale;
  }) => Promise<void>;
  regenerateMessage: (params: {
    businessId: string;
    messageId: string;
    locale: SupportedLocale;
  }) => Promise<void>;
  resetAll: () => void;
}

export const useStreamStore = create<StreamStoreState>((set, get) => {
  tokenBuffer.configure((delta) => {
    const { activeConversationId, streamingMessageId, isStreaming } = get();
    if (!isStreaming || !activeConversationId || !streamingMessageId) return;
    set((state) => {
      const list = state.messagesByConversation[activeConversationId] ?? [];
      const idx = list.findIndex((m) => m._id === streamingMessageId);
      if (idx === -1) return state;
      const next = [...list];
      const existing = next[idx]!;
      next[idx] = { ...existing, content: existing.content + delta };
      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [activeConversationId]: next,
        },
      };
    });
  });

  const bindSocketListeners = () => {
    if (socketBound) return;
    socketBound = true;
    const sock = getSocket();

    sock.on("connect", () => set({ socketConnected: true }));
    sock.on("disconnect", () => set({ socketConnected: false }));

    sock.on("chat:stream.start", (evt: StreamStartEvent) => {
      const { activeConversationId, isStreaming, streamingMessageId } = get();
      if (!isStreaming || evt.conversationId !== activeConversationId) return;
      // Bind server messageId onto optimistic assistant placeholder
      set((state) => {
        const list = state.messagesByConversation[evt.conversationId] ?? [];
        const updated = list.map((m) =>
          m._id === streamingMessageId ? { ...m, _id: evt.messageId, seq: evt.seq } : m,
        );
        return {
          streamingMessageId: evt.messageId,
          pipelineSteps: [
            {
              step: "diagnostic",
              status: "completed",
              labelEn: "Context & facts loaded",
              labelAr: "تم تحميل السياق والحقائق",
            },
            {
              step: "report",
              status: "running",
              labelEn: "Streaming verified response...",
              labelAr: "جاري بث الإجابة الموثّقة...",
            },
          ],
          messagesByConversation: {
            ...state.messagesByConversation,
            [evt.conversationId]: updated,
          },
        };
      });
    });

    sock.on("chat:stream.chunk", (evt: StreamChunkEvent) => {
      const { activeConversationId, isStreaming } = get();
      if (!isStreaming || evt.conversationId !== activeConversationId) return;
      // Ignore raw burst chunks while our smooth revealer is already animating the verified text
      if (revealTargetMessageId === evt.messageId) return;
      // Rebind if chunk arrived slightly before start
      if (get().streamingMessageId !== evt.messageId) {
        set((state) => {
          const list = state.messagesByConversation[evt.conversationId] ?? [];
          const hasId = list.some((m) => m._id === evt.messageId);
          if (hasId) return { streamingMessageId: evt.messageId };
          const lastIdx = list.length - 1;
          if (lastIdx >= 0 && list[lastIdx]?.role === "assistant" && list[lastIdx]?.status === "streaming") {
            const copy = [...list];
            copy[lastIdx] = { ...copy[lastIdx]!, _id: evt.messageId };
            return {
              streamingMessageId: evt.messageId,
              messagesByConversation: {
                ...state.messagesByConversation,
                [evt.conversationId]: copy,
              },
            };
          }
          return state;
        });
      }
      if (IS_TEST_ENV) {
        tokenBuffer.push(evt.chunk);
      }
    });

    sock.on("chat:stream.done", (evt: StreamDoneEvent) => {
      const { activeConversationId, streamingMessageId } = get();
      if (evt.conversationId !== activeConversationId) return;
      tokenBuffer.clear();
      startSmoothReveal({
        conversationId: evt.conversationId,
        finalMessage: { ...evt.message, status: "completed" },
        placeholderId: streamingMessageId,
        set,
        get,
      });
    });

    sock.on("chat:stream.error", (evt: StreamErrorEvent) => {
      const { activeConversationId } = get();
      if (evt.conversationId !== activeConversationId) return;
      tokenBuffer.clear();
      set((state) => {
        const list = state.messagesByConversation[evt.conversationId] ?? [];
        const nextList = list.map((m) =>
          m._id === evt.messageId || m._id === state.streamingMessageId
            ? {
                ...m,
                status: "failed" as const,
                error: { code: evt.code, message: evt.code },
              }
            : m,
        );
        return {
          isStreaming: false,
          streamingMessageId: null,
          activeTurnId: null,
          abortController: null,
          lastError: evt.code || "Stream error",
          messagesByConversation: {
            ...state.messagesByConversation,
            [evt.conversationId]: nextList,
          },
        };
      });
    });
  };

  return {
    conversations: [],
    activeConversationId: null,
    messagesByConversation: {},
    isLoadingList: false,
    isLoadingMessages: false,
    isStreaming: false,
    mode: "deep_or",
    activeTurnId: null,
    streamingMessageId: null,
    abortController: null,
    pipelineSteps: [],
    lastError: null,
    socketConnected: false,

    setMode: (mode) => set({ mode }),
    clearError: () => set({ lastError: null }),
    bindSocketListeners,

    resetAll: () => {
      stopRevealAnimation();
      tokenBuffer.clear();
      get().abortController?.abort();
      leaveConversationRoom();
      if (lastBusinessId) {
        persistActiveConversation(lastBusinessId, null);
      }
      set({
        conversations: [],
        activeConversationId: null,
        messagesByConversation: {},
        isStreaming: false,
        activeTurnId: null,
        streamingMessageId: null,
        abortController: null,
        pipelineSteps: [],
        lastError: null,
      });
    },

    loadConversations: async (businessId) => {
      lastBusinessId = businessId;
      set({ isLoadingList: true });
      try {
        const res = await chatApi.listConversations(businessId);
        const list = res.conversations ?? [];
        set({ conversations: list });
        // Restore active chat across page reloads (F5) using ?chat= or localStorage
        const current = get().activeConversationId;
        if (!current && list.length > 0) {
          const saved = readSavedConversation(businessId);
          if (saved && list.some((c) => c._id === saved)) {
            await get().selectConversation(businessId, saved);
          }
        }
      } finally {
        set({ isLoadingList: false });
      }
    },

    selectConversation: async (businessId, conversationId) => {
      stopRevealAnimation();
      if (get().isStreaming) {
        get().stopStreaming();
      }
      persistActiveConversation(businessId, conversationId);
      set({
        activeConversationId: conversationId,
        lastError: null,
        pipelineSteps: [],
      });

      bindSocketListeners();
      void joinConversationRoom(conversationId);
      set({ isLoadingMessages: true });
      try {
        const res = await chatApi.getConversation(businessId, conversationId);
        set((state) => ({
          messagesByConversation: {
            ...state.messagesByConversation,
            [conversationId]: res.messages ?? [],
          },
        }));
      } catch (err) {
        set({
          lastError: err instanceof Error ? err.message : "Failed to load chat",
        });
      } finally {
        set({ isLoadingMessages: false });
      }
    },

    startNewChat: () => {
      stopRevealAnimation();
      if (get().isStreaming) {
        get().stopStreaming();
      }
      leaveConversationRoom();
      persistActiveConversation(lastBusinessId, null);
      set({
        activeConversationId: null,
        lastError: null,
        pipelineSteps: [],
      });
    },

    deleteConversation: async (businessId, conversationId) => {
      if (get().activeConversationId === conversationId && get().isStreaming) {
        get().stopStreaming();
      }
      await chatApi.deleteConversation(businessId, conversationId);
      if (get().activeConversationId === conversationId) {
        persistActiveConversation(businessId, null);
      }
      set((state) => {
        const nextConversations = state.conversations.filter(
          (c) => c._id !== conversationId,
        );
        const nextMap = { ...state.messagesByConversation };
        delete nextMap[conversationId];
        return {
          conversations: nextConversations,
          messagesByConversation: nextMap,
          activeConversationId:
            state.activeConversationId === conversationId
              ? null
              : state.activeConversationId,
        };
      });
    },

    stopStreaming: () => {
      stopRevealAnimation();
      tokenBuffer.flushNow();
      const { abortController, activeConversationId, streamingMessageId } = get();
      abortController?.abort();
      set((state) => {
        if (!activeConversationId || !streamingMessageId) {
          return {
            isStreaming: false,
            activeTurnId: null,
            streamingMessageId: null,
            abortController: null,
          };
        }
        const list = state.messagesByConversation[activeConversationId] ?? [];
        const nextList = list.map((m) =>
          m._id === streamingMessageId && m.status === "streaming"
            ? { ...m, status: "aborted" as const }
            : m,
        );
        return {
          isStreaming: false,
          activeTurnId: null,
          streamingMessageId: null,
          abortController: null,
          messagesByConversation: {
            ...state.messagesByConversation,
            [activeConversationId]: nextList,
          },
        };
      });
    },

    sendMessage: async ({ businessId, prompt, locale, skipAppendUser = false }) => {
      const trimmed = prompt.trim();
      if (!trimmed || get().isStreaming) return;

      const turnId = createUuid();
      const clientMessageId = createUuid();
      const controller = new AbortController();

      let conversationId = get().activeConversationId;
      const nowIso = new Date().toISOString();

      // Create conversation on demand if starting from New Chat Hub
      if (!conversationId) {
        try {
          const created = await chatApi.createConversation(businessId, {
            title: trimmed.slice(0, 80),
            locale,
          });
          conversationId = created._id;
          persistActiveConversation(businessId, conversationId);
          set((state) => ({
            conversations: [created, ...state.conversations],
            activeConversationId: conversationId,
          }));
        } catch (err) {
          set({
            lastError:
              err instanceof Error
                ? err.message
                : "Failed to start conversation",
          });
          return;
        }
      }

      const tempUserId = `usr_${clientMessageId}`;
      const tempAssistantId = `ast_${turnId}`;

      const optimisticUser: ChatMessage = {
        _id: tempUserId,
        conversationId,
        role: "user",
        content: trimmed,
        status: "completed",
        clientMessageId,
        createdAt: nowIso,
      };

      const optimisticAssistant: ChatMessage = {
        _id: tempAssistantId,
        conversationId,
        role: "assistant",
        content: "",
        status: "streaming",
        createdAt: nowIso,
      };

      set((state) => {
        const existing = state.messagesByConversation[conversationId!] ?? [];
        const appended = skipAppendUser
          ? [...existing, optimisticAssistant]
          : [...existing, optimisticUser, optimisticAssistant];
        return {
          isStreaming: true,
          activeTurnId: turnId,
          streamingMessageId: tempAssistantId,
          abortController: controller,
          lastError: null,
          pipelineSteps: [
            {
              step: "diagnostic",
              status: "running",
              labelEn: "Inspecting Living Profile & constraints...",
              labelAr: "جاري فحص ملف البيزنس الحي والقيود...",
            },
          ],
          messagesByConversation: {
            ...state.messagesByConversation,
            [conversationId!]: appended,
          },
        };
      });

      // ─── Optional Python FastAPI Typed SSE Transport (apps/api) ───
      if (SSE_API_URL) {
        await streamTypedSSE(
          {
            baseUrl: SSE_API_URL,
            sessionId: conversationId,
            message: trimmed,
            locale,
            signal: controller.signal,
          },
          {
            onEvent: (evt) => {
              if (get().activeTurnId !== turnId) return;
              if (evt.event === "stage.update") {
                set((state) => {
                  const others = state.pipelineSteps.filter(
                    (s) => s.step !== evt.data.step,
                  );
                  return {
                    pipelineSteps: [
                      ...others,
                      {
                        step: evt.data.step,
                        status: evt.data.status,
                        labelEn: evt.data.label_en,
                        labelAr: evt.data.label_ar,
                      },
                    ],
                  };
                });
              } else if (evt.event === "text.delta") {
                tokenBuffer.push(evt.data.delta);
              } else if (evt.event === "trust.verified") {
                set((state) => {
                  const list = state.messagesByConversation[conversationId!] ?? [];
                  return {
                    messagesByConversation: {
                      ...state.messagesByConversation,
                      [conversationId!]: list.map((m) =>
                        m._id === tempAssistantId
                          ? {
                              ...m,
                              trust: {
                                state: evt.data.passed === false ? "failed" : "verified",
                                verifiedNumbers: evt.data.verified_numbers,
                                unverifiedNumbers: evt.data.unverified_numbers,
                                passed: evt.data.passed,
                              },
                            }
                          : m,
                      ),
                    },
                  };
                });
              } else if (evt.event === "stream.error") {
                const errMsg =
                  locale === "ar" ? evt.data.message_ar : evt.data.message_en;
                set({ lastError: errMsg });
              } else if (evt.event === "stream.done") {
                tokenBuffer.flushNow();
                set((state) => {
                  const list = state.messagesByConversation[conversationId!] ?? [];
                  return {
                    isStreaming: false,
                    activeTurnId: null,
                    streamingMessageId: null,
                    abortController: null,
                    messagesByConversation: {
                      ...state.messagesByConversation,
                      [conversationId!]: list.map((m) =>
                        m._id === tempAssistantId
                          ? {
                              ...m,
                              _id: evt.data.message_id || m._id,
                              status: "completed" as const,
                              usage: { latencyMs: evt.data.latency_ms },
                            }
                          : m,
                      ),
                    },
                  };
                });
              }
            },
            onError: (err) => {
              if (get().activeTurnId !== turnId) return;
              tokenBuffer.clear();
              set((state) => {
                const list = state.messagesByConversation[conversationId!] ?? [];
                return {
                  isStreaming: false,
                  activeTurnId: null,
                  streamingMessageId: null,
                  abortController: null,
                  lastError: err.message,
                  messagesByConversation: {
                    ...state.messagesByConversation,
                    [conversationId!]: list.map((m) =>
                      m._id === tempAssistantId
                        ? { ...m, status: "failed" as const, error: { message: err.message } }
                        : m,
                    ),
                  },
                };
              });
            },
            onClose: () => {
              if (get().activeTurnId !== turnId) return;
              tokenBuffer.flushNow();
              set({
                isStreaming: false,
                activeTurnId: null,
                streamingMessageId: null,
                abortController: null,
              });
            },
          },
        );
        return;
      }

      // ─── Live Rita-Backend Socket.IO + REST Turn ───
      bindSocketListeners();
      await joinConversationRoom(conversationId);

      try {
        const res = await chatApi.sendMessage(
          businessId,
          conversationId,
          { content: trimmed, clientMessageId },
          controller.signal,
        );

        // Guard against stale turn if user switched chat or stopped
        if (get().activeTurnId !== turnId && get().activeConversationId !== conversationId) {
          return;
        }

        tokenBuffer.clear();
        const reconciledAssistant: ChatMessage = {
          ...res.assistantMessage,
          status: "completed",
          piiDetected: res.piiDetected,
          missingDataPrompt: res.missingDataPrompt,
        };
        startSmoothReveal({
          conversationId: conversationId!,
          finalMessage: reconciledAssistant,
          placeholderId: tempAssistantId,
          tempUserId,
          finalUserMessage: res.userMessage,
          set,
          get,
        });
      } catch (err) {
        tokenBuffer.clear();
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        const message =
          err instanceof Error ? err.message : "Failed to send message";
        set((state) => {
          const list = state.messagesByConversation[conversationId!] ?? [];
          return {
            isStreaming: false,
            activeTurnId: null,
            streamingMessageId: null,
            abortController: null,
            lastError: message,
            messagesByConversation: {
              ...state.messagesByConversation,
              [conversationId!]: list.map((m) =>
                m._id === tempAssistantId || m._id === state.streamingMessageId
                  ? { ...m, status: "failed" as const, error: { message } }
                  : m,
              ),
            },
          };
        });
      }
    },

    retryLastFailed: async (businessId, locale) => {
      if (get().isStreaming) return;
      const convId = get().activeConversationId;
      if (!convId) return;
      const list = get().messagesByConversation[convId] ?? [];
      const lastUser = [...list].reverse().find((m) => m.role === "user");
      if (!lastUser) return;

      // Remove ONLY the trailing failed/aborted assistant message — NEVER duplicate user message
      set((state) => {
        const current = state.messagesByConversation[convId] ?? [];
        const last = current[current.length - 1];
        const trimmed =
          last?.role === "assistant" &&
          (last.status === "failed" || last.status === "aborted")
            ? current.slice(0, -1)
            : current;
        return {
          lastError: null,
          messagesByConversation: {
            ...state.messagesByConversation,
            [convId]: trimmed,
          },
        };
      });

      await get().sendMessage({
        businessId,
        prompt: lastUser.content,
        locale,
        skipAppendUser: true,
      });
    },

    editMessageAndResend: async ({ businessId, messageId, content }) => {
      const trimmed = content.trim();
      if (!trimmed || get().isStreaming) return;
      const convId = get().activeConversationId;
      if (!convId) return;

      const list = get().messagesByConversation[convId] ?? [];
      const targetIdx = list.findIndex((m) => m._id === messageId);
      if (targetIdx === -1) return;

      const controller = new AbortController();
      const turnId = `turn_${createUuid()}`;
      const tempUserId = `temp_user_${createUuid()}`;
      const tempAssistantId = `temp_asst_${createUuid()}`;
      const prefix = list.slice(0, targetIdx);

      const optimisticUser: ChatMessage = {
        _id: tempUserId,
        conversationId: convId,
        role: "user",
        content: trimmed,
        status: "completed",
        createdAt: new Date().toISOString(),
      };
      const optimisticAssistant: ChatMessage = {
        _id: tempAssistantId,
        conversationId: convId,
        role: "assistant",
        content: "",
        status: "streaming",
        createdAt: new Date().toISOString(),
      };

      set((state) => ({
        isStreaming: true,
        activeTurnId: turnId,
        streamingMessageId: tempAssistantId,
        abortController: controller,
        lastError: null,
        pipelineSteps: [
          {
            step: "diagnostic",
            status: "running",
            labelEn: "Re-evaluating edited message & facts...",
            labelAr: "جاري إعادة تحليل الرسالة المعدّلة والحقائق...",
          },
        ],
        messagesByConversation: {
          ...state.messagesByConversation,
          [convId]: [...prefix, optimisticUser, optimisticAssistant],
        },
      }));

      bindSocketListeners();
      await joinConversationRoom(convId);

      try {
        const res = await chatApi.editMessage(
          businessId,
          convId,
          messageId,
          { content: trimmed },
          controller.signal,
        );
        tokenBuffer.clear();
        const reconciledAssistant: ChatMessage = {
          ...res.assistantMessage,
          status: "completed",
          piiDetected: res.piiDetected,
          missingDataPrompt: res.missingDataPrompt,
        };
        startSmoothReveal({
          conversationId: convId,
          finalMessage: reconciledAssistant,
          placeholderId: tempAssistantId,
          tempUserId,
          finalUserMessage: res.userMessage,
          set,
          get,
        });
      } catch (err) {
        tokenBuffer.clear();
        const message = err instanceof Error ? err.message : "Failed to edit message";
        set((state) => ({
          isStreaming: false,
          activeTurnId: null,
          streamingMessageId: null,
          abortController: null,
          lastError: message,
          messagesByConversation: {
            ...state.messagesByConversation,
            [convId]: (state.messagesByConversation[convId] ?? []).map((m) =>
              m._id === tempAssistantId || m._id === state.streamingMessageId
                ? { ...m, status: "failed" as const, error: { message } }
                : m,
            ),
          },
        }));
      }
    },

    regenerateMessage: async ({ businessId, messageId, locale }) => {
      if (get().isStreaming) return;
      const convId = get().activeConversationId;
      if (!convId) return;

      const list = get().messagesByConversation[convId] ?? [];
      const targetIdx = list.findIndex((m) => m._id === messageId);
      if (targetIdx === -1) return;

      const targetMsg = list[targetIdx]!;
      let userIdx = targetIdx;
      if (targetMsg.role !== "user") {
        userIdx = -1;
        for (let i = targetIdx - 1; i >= 0; i--) {
          if (list[i]?.role === "user") {
            userIdx = i;
            break;
          }
        }
      }
      if (userIdx === -1) return;
      const userPrompt = list[userIdx]!.content;

      // If this is only a client-side temp message, fall back to sendMessage
      if (messageId.startsWith("temp_")) {
        await get().retryLastFailed(businessId, locale);
        return;
      }

      const controller = new AbortController();
      const turnId = `turn_${createUuid()}`;
      const tempUserId = `temp_user_${createUuid()}`;
      const tempAssistantId = `temp_asst_${createUuid()}`;
      const prefix = list.slice(0, userIdx);

      const optimisticUser: ChatMessage = {
        _id: tempUserId,
        conversationId: convId,
        role: "user",
        content: userPrompt,
        status: "completed",
        createdAt: new Date().toISOString(),
      };
      const optimisticAssistant: ChatMessage = {
        _id: tempAssistantId,
        conversationId: convId,
        role: "assistant",
        content: "",
        status: "streaming",
        createdAt: new Date().toISOString(),
      };

      set((state) => ({
        isStreaming: true,
        activeTurnId: turnId,
        streamingMessageId: tempAssistantId,
        abortController: controller,
        lastError: null,
        pipelineSteps: [
          {
            step: "diagnostic",
            status: "running",
            labelEn: "Regenerating verified response...",
            labelAr: "جاري إعادة توليد الإجابة الموثّقة...",
          },
        ],
        messagesByConversation: {
          ...state.messagesByConversation,
          [convId]: [...prefix, optimisticUser, optimisticAssistant],
        },
      }));

      bindSocketListeners();
      await joinConversationRoom(convId);

      try {
        const res = await chatApi.regenerateMessage(
          businessId,
          convId,
          messageId,
          controller.signal,
        );
        tokenBuffer.clear();
        const reconciledAssistant: ChatMessage = {
          ...res.assistantMessage,
          status: "completed",
          piiDetected: res.piiDetected,
          missingDataPrompt: res.missingDataPrompt,
        };
        startSmoothReveal({
          conversationId: convId,
          finalMessage: reconciledAssistant,
          placeholderId: tempAssistantId,
          tempUserId,
          finalUserMessage: res.userMessage,
          set,
          get,
        });
      } catch (err) {
        tokenBuffer.clear();
        const message =
          err instanceof Error ? err.message : "Failed to regenerate response";
        set((state) => ({
          isStreaming: false,
          activeTurnId: null,
          streamingMessageId: null,
          abortController: null,
          lastError: message,
          messagesByConversation: {
            ...state.messagesByConversation,
            [convId]: (state.messagesByConversation[convId] ?? []).map((m) =>
              m._id === tempAssistantId || m._id === state.streamingMessageId
                ? { ...m, status: "failed" as const, error: { message } }
                : m,
            ),
          },
        }));
      }
    },
  };
});
