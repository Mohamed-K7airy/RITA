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
import { createUuid } from "@/lib/utils";
import { useAuthStore } from "@/stores/authStore";
import { streamTypedSSE } from "@/stream/sseTransport";
import type { ChatMode, StreamStageItem } from "@/stream/types";

const SSE_API_URL = (import.meta.env.VITE_SSE_API_URL as string | undefined) || "";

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

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const id = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(id);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function buildDemoAnswer(prompt: string, locale: SupportedLocale, mode: ChatMode): string {
  if (locale === "ar") {
    return `### التحليل المالي والتخصيص الأمثل للميزانية (${mode === "deep_or" ? "وضع OR العميق" : "تحليل ريتا"})

بناءً على بيانات **ملف البيزنس الحي** وسقف التجهيز الأسبوعي (**400 طلب/أسبوع**)، يُظهر محرك بحوث العمليات (\`budget_allocation\`) أن إعادة توجيه **5,500 ج.م** من حملات الاستحواذ المتشبعة إلى **إعادة الاستهداف وتنشيط واتساب** يرفع صافي الربح بنسبة **+19.4%**.

| القناة التسويقية | الإنفاق الحالي | التوزيع الأمثل (OR) | الفرق |
|---|---:|---:|---:|
| استحواذ Meta | 14,000 ج.م | 8,500 ج.م | -5,500 ج.م |
| إعادة الاستهداف | 6,000 ج.م | 9,500 ج.م | +3,500 ج.م |
| تنشيط واتساب | 4,000 ج.م | 6,000 ج.م | +2,000 ج.م |

#### خطة التنفيذ من 3 خطوات
1. **تأكيد طلبات الـ COD الأعلى من 520 ج.م** عبر واتساب خلال 15 دقيقة لخفض المرتجعات من **22.0%** إلى أقل من **15.0%**.
2. **تطبيق التوزيع الأمثل للميزانية** مع حماية هامش مساهمة **142 ج.م / طلب**.
3. **متابعة قيد الطاقة الأسبوعية** (سعر الظل يؤكد أن توسيع التجهيز يحقق أعلى عائد حدي).`;
  }

  const lower = prompt.toLowerCase();
  const title =
    lower.includes("cod") || lower.includes("return")
      ? "### COD Return Rate & Contribution Margin Analysis"
      : "### Deterministic Unit Economics & OR Optimal Allocation";

  return `${title}

Based on your **Living Business Profile** and weekly fulfilment cap (**400 orders/week**), the deterministic OR solver (\`budget_allocation\`) confirms that reallocating **5,500 EGP** from saturated cold acquisition to **Retargeting & WhatsApp Reactivation** delivers a **+19.4%** monthly net profit uplift.

| Channel | Current Spend | OR Optimal | Delta |
|---|---:|---:|---:|
| Meta Acquisition | 14,000 EGP | 8,500 EGP | -5,500 EGP |
| Meta Retargeting | 6,000 EGP | 9,500 EGP | +3,500 EGP |
| WhatsApp Reactivation | 4,000 EGP | 6,000 EGP | +2,000 EGP |

#### Recommended 3-Step Plan
1. **Confirm high-AOV COD orders (> 520 EGP)** via WhatsApp within 15 minutes to drop returns from **22.0%** toward **< 15.0%**.
2. **Shift weekly spend** to the OR-optimal split while preserving **142 EGP** net margin per delivered order.
3. **Monitor the binding fulfilment constraint** — shadow price shows expanding weekly packing slots yields higher marginal profit than adding cold ad budget.`;
}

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
      tokenBuffer.push(evt.chunk);
    });

    sock.on("chat:stream.done", (evt: StreamDoneEvent) => {
      const { activeConversationId, isStreaming } = get();
      if (evt.conversationId !== activeConversationId) return;
      tokenBuffer.flushNow();
      set((state) => {
        const list = state.messagesByConversation[evt.conversationId] ?? [];
        const targetId = evt.message._id;
        const placeholderId = state.streamingMessageId;
        const idx = list.findIndex(
          (m) => m._id === targetId || (placeholderId && m._id === placeholderId),
        );
        const reconciled: ChatMessage = {
          ...evt.message,
          status: "completed",
        };
        const nextList =
          idx >= 0
            ? list.map((m, i) => (i === idx ? reconciled : m))
            : [...list, reconciled];

        return {
          isStreaming: isStreaming ? false : state.isStreaming,
          streamingMessageId: null,
          activeTurnId: null,
          abortController: null,
          pipelineSteps: [
            {
              step: "diagnostic",
              status: "completed",
              labelEn: "Context & facts loaded",
              labelAr: "تم تحميل السياق والحقائق",
            },
            {
              step: "report",
              status: "completed",
              labelEn: "Verified via Trust Gate",
              labelAr: "تم التحقق عبر بوابة الثقة",
              latencyMs: evt.message.usage?.latencyMs,
            },
          ],
          messagesByConversation: {
            ...state.messagesByConversation,
            [evt.conversationId]: nextList,
          },
        };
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
      tokenBuffer.clear();
      get().abortController?.abort();
      leaveConversationRoom();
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
      if (useAuthStore.getState().isDemo) {
        return;
      }
      set({ isLoadingList: true });
      try {
        const res = await chatApi.listConversations(businessId);
        set({ conversations: res.conversations ?? [] });
      } finally {
        set({ isLoadingList: false });
      }
    },

    selectConversation: async (businessId, conversationId) => {
      if (get().isStreaming) {
        get().stopStreaming();
      }
      set({
        activeConversationId: conversationId,
        lastError: null,
        pipelineSteps: [],
      });

      if (useAuthStore.getState().isDemo) return;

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
      if (get().isStreaming) {
        get().stopStreaming();
      }
      leaveConversationRoom();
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
      if (!useAuthStore.getState().isDemo) {
        await chatApi.deleteConversation(businessId, conversationId);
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

      const isDemo = useAuthStore.getState().isDemo;
      const mode = get().mode;
      const turnId = createUuid();
      const clientMessageId = createUuid();
      const controller = new AbortController();

      let conversationId = get().activeConversationId;
      const nowIso = new Date().toISOString();

      // Create conversation on demand if starting from New Chat Hub
      if (!conversationId) {
        if (isDemo) {
          conversationId = `conv_demo_${Date.now().toString(36)}`;
          const demoConv: Conversation = {
            _id: conversationId,
            businessId,
            title: trimmed.slice(0, 64),
            locale,
            status: "active",
            lastMessageAt: nowIso,
          };
          set((state) => ({
            conversations: [demoConv, ...state.conversations],
            activeConversationId: conversationId,
          }));
        } else {
          try {
            const created = await chatApi.createConversation(businessId, {
              title: trimmed.slice(0, 80),
              locale,
            });
            conversationId = created._id;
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

      // ─── Interactive Demo Stream (60fps RAF buffered) ───
      if (isDemo) {
        const startedAt = performance.now();
        try {
          await sleepWithAbort(320, controller.signal);
          if (get().activeTurnId !== turnId) return;
          set({
            pipelineSteps: [
              {
                step: "diagnostic",
                status: "completed",
                labelEn: "Loaded Living Business Profile facts",
                labelAr: "تم تحميل حقائق ملف البيزنس الحي",
              },
              {
                step: "optimize",
                status: "running",
                labelEn: "Solving deterministic OR model (budget_allocation)...",
                labelAr: "جاري حل نموذج بحوث العمليات الحتمي...",
              },
            ],
          });
          await sleepWithAbort(380, controller.signal);
          if (get().activeTurnId !== turnId) return;
          set({
            pipelineSteps: [
              {
                step: "diagnostic",
                status: "completed",
                labelEn: "Loaded Living Business Profile facts",
                labelAr: "تم تحميل حقائق ملف البيزنس الحي",
              },
              {
                step: "optimize",
                status: "completed",
                labelEn: "OR solver reached OPTIMAL (+19.4% uplift)",
                labelAr: "وصل محرك OR للحل الأمثل (+19.4% زيادة)",
              },
              {
                step: "report",
                status: "running",
                labelEn: "Streaming verified response...",
                labelAr: "جاري بث الإجابة الموثّقة...",
              },
            ],
          });

          const fullText = buildDemoAnswer(trimmed, locale, mode);
          const tokens = fullText.split(/(\s+)/);
          for (let i = 0; i < tokens.length; i += 4) {
            if (get().activeTurnId !== turnId) return;
            tokenBuffer.push(tokens.slice(i, i + 4).join(""));
            await sleepWithAbort(16, controller.signal);
          }

          tokenBuffer.flushNow();
          if (get().activeTurnId !== turnId) return;
          const elapsed = Math.round(performance.now() - startedAt);
          set((state) => {
            const list = state.messagesByConversation[conversationId!] ?? [];
            return {
              isStreaming: false,
              activeTurnId: null,
              streamingMessageId: null,
              abortController: null,
              pipelineSteps: [
                ...state.pipelineSteps.map((s) => ({
                  ...s,
                  status: "completed" as const,
                })),
              ],
              messagesByConversation: {
                ...state.messagesByConversation,
                [conversationId!]: list.map((m) =>
                  m._id === tempAssistantId
                    ? {
                        ...m,
                        status: "completed",
                        trust: {
                          state: "verified",
                          verifiedNumbers: 9,
                          unverifiedNumbers: 0,
                          passed: true,
                        },
                        usage: { model: "rita-or-v2", latencyMs: elapsed },
                      }
                    : m,
                ),
              },
            };
          });
        } catch (err) {
          tokenBuffer.flushNow();
          if (err instanceof DOMException && err.name === "AbortError") return;
          set({
            isStreaming: false,
            activeTurnId: null,
            streamingMessageId: null,
            abortController: null,
            lastError: err instanceof Error ? err.message : "Demo stream error",
          });
        }
        return;
      }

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

        tokenBuffer.flushNow();
        set((state) => {
          const list = state.messagesByConversation[conversationId!] ?? [];
          const reconciledAssistant: ChatMessage = {
            ...res.assistantMessage,
            status: "completed",
            piiDetected: res.piiDetected,
            missingDataPrompt: res.missingDataPrompt,
          };

          const updated = list.map((m) => {
            if (m._id === tempUserId) return res.userMessage;
            if (
              m._id === tempAssistantId ||
              m._id === state.streamingMessageId ||
              m._id === res.assistantMessage._id
            ) {
              return reconciledAssistant;
            }
            return m;
          });

          // Deduplicate if socket chat:stream.done already inserted reconciledAssistant
          const seen = new Set<string>();
          const deduped = updated.filter((m) => {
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
                latencyMs: res.assistantMessage.usage?.latencyMs,
              },
            ],
            messagesByConversation: {
              ...state.messagesByConversation,
              [conversationId!]: deduped,
            },
          };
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
  };
});
