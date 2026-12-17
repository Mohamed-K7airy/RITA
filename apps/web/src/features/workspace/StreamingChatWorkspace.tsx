import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  Loader2,
  MessageSquareText,
  Send,
  Sparkles,
  Square,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { SupportedLocale } from "@/api/contracts";
import type { UploadedFileMetadata } from "@/api/mocks/mockStreamAdapter";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/design-system/components/EmptyState";
import { ErrorState } from "@/design-system/components/ErrorState";
import { StagePill } from "@/design-system/components/StagePill";
import { ChatHistoryMenu } from "@/features/workspace/ChatHistoryMenu";
import { ChatMessageBubble } from "@/features/workspace/ChatMessageBubble";
import {
  AttachmentList,
  FileUploadButton,
} from "@/features/workspace/FileUploadChip";
import { useStreamStore } from "@/stream/streamStore";

const STARTER_KEYS = ["budget", "cod", "inventory"] as const;

export function StreamingChatWorkspace() {
  const { t, i18n } = useTranslation();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";

  const sessions = useStreamStore((s) => s.sessions);
  const activeSessionId = useStreamStore((s) => s.activeSessionId);
  const isStreaming = useStreamStore((s) => s.isStreaming);
  const activeStage = useStreamStore((s) => s.activeStage);
  const stageLabel = useStreamStore((s) => s.stageLabel);
  const lastError = useStreamStore((s) => s.lastError);
  const sendMessage = useStreamStore((s) => s.sendMessage);
  const stopStreaming = useStreamStore((s) => s.stopStreaming);
  const retryLastMessage = useStreamStore((s) => s.retryLastMessage);

  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<UploadedFileMetadata[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isPinnedToBottom, setIsPinnedToBottom] = useState(true);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const submittingRef = useRef(false);
  const activeSession = sessions.find((s) => s.id === activeSessionId);
  const messages = useMemo(
    () => activeSession?.messages ?? [],
    [activeSession?.messages],
  );

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    setIsPinnedToBottom(true);
  }, []);

  // Smart Scroll Anchoring (§5.2): auto-follow only while user is at bottom
  useEffect(() => {
    if (isPinnedToBottom) {
      const el = scrollContainerRef.current;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    }
  }, [messages, isPinnedToBottom]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setIsPinnedToBottom(distanceFromBottom < 48);
  };

  const hasUploadingAttachment = attachments.some(
    (a) => a.status === "uploading",
  );

  // Auto-grow composer textarea smoothly up to 128px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [input]);

  const handleSubmit = async (overridePrompt?: string) => {
    const text = (overridePrompt ?? input).trim();
    if (
      submittingRef.current ||
      (!text && attachments.length === 0) ||
      isStreaming ||
      hasUploadingAttachment
    ) {
      return;
    }
    submittingRef.current = true;
    const readyAttachments = attachments.filter((a) => a.status === "analyzed");
    setInput("");
    setAttachments([]);
    setUploadError(null);
    setIsPinnedToBottom(true);

    try {
      await sendMessage({
        prompt: text || t("chat.uploadedFilePrompt"),
        locale,
        attachments: readyAttachments,
      });
    } finally {
      submittingRef.current = false;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {/* Chat Header */}
      <div className="flex items-center justify-between gap-2 border-b px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <ChatHistoryMenu />
          <div className="min-w-0 text-start">
            <h2 className="truncate text-sm font-semibold text-foreground">
              {t("chat.paneTitle")}
            </h2>
            <p className="truncate text-[11px] text-muted-foreground">
              {isStreaming && stageLabel
                ? locale === "ar"
                  ? stageLabel.ar
                  : stageLabel.en
                : t("chat.paneSubtitle")}
            </p>
          </div>
        </div>
        <StagePill stage={activeStage} active={isStreaming} />
      </div>

      {/* Live Long-Running Streaming Stage Progress Bar */}
      {isStreaming && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between gap-2 border-b bg-accent/50 px-4 py-1.5 text-xs text-accent-foreground"
        >
          <span className="inline-flex min-w-0 items-center gap-2">
            <Loader2 className="size-3.5 shrink-0 animate-spin text-brand-blue" />
            <span className="truncate font-medium">
              {stageLabel
                ? locale === "ar"
                  ? stageLabel.ar
                  : stageLabel.en
                : t("chat.thinking")}
            </span>
          </span>
          <span className="shrink-0 text-[11px] opacity-80">
            {t(`stages.${activeStage}`)}
          </span>
        </div>
      )}

      {/* Scrollable Message Stream */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
      >
        {messages.length === 0 ? (
          <div className="space-y-4">
            <EmptyState
              icon={MessageSquareText}
              title={t("chat.emptyTitle")}
              description={t("chat.emptyDescription")}
              tag={t("chat.sprintTag")}
            />

            <div className="space-y-2 text-start">
              <p className="text-xs font-medium text-muted-foreground">
                {t("chat.startersTitle")}
              </p>
              <div className="grid grid-cols-1 gap-2">
                {STARTER_KEYS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    disabled={isStreaming}
                    onClick={() => void handleSubmit(t(`chat.starters.${key}`))}
                    className="flex items-start gap-2.5 rounded-xl border bg-card p-3 text-start text-xs text-foreground transition-colors hover:border-brand-blue/50 hover:bg-accent/40 disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
                  >
                    <Sparkles className="mt-0.5 size-3.5 shrink-0 text-brand-blue" />
                    <span className="leading-relaxed">
                      {t(`chat.starters.${key}`)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {messages.map((msg) => (
              <ChatMessageBubble
                key={msg.id}
                message={msg}
                onRetry={() => void retryLastMessage(locale)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Smart Scroll Floating Pill (§5.2) */}
      {!isPinnedToBottom && messages.length > 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-20 z-10 flex justify-center">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => scrollToBottom("smooth")}
            className="pointer-events-auto gap-1.5 rounded-full border bg-card/95 shadow-md"
          >
            <ArrowDown className="size-3.5 text-brand-blue" />
            <span>{t("chat.continueReading")}</span>
          </Button>
        </div>
      )}

      {/* Composer + File Upload */}
      <div className="border-t bg-card p-3">
        {uploadError && (
          <div className="mb-2">
            <ErrorState
              title={t("chat.uploadErrorTitle")}
              description={uploadError}
            />
          </div>
        )}

        {lastError && (
          <div className="mb-2">
            <ErrorState
              title={t("chat.streamErrorTitle")}
              description={lastError}
              onRetry={() => void retryLastMessage(locale)}
            />
          </div>
        )}

        <AttachmentList
          attachments={attachments}
          onRemove={(id) =>
            setAttachments((prev) => prev.filter((item) => item.id !== id))
          }
        />

        <div className="flex items-end gap-2 rounded-xl border bg-background px-2.5 py-2 focus-within:ring-2 focus-within:ring-ring">
          <FileUploadButton
            disabled={isStreaming}
            onAddAttachment={(item) => {
              setUploadError(null);
              setAttachments((prev) => [...prev, item]);
            }}
            onUpdateAttachment={(id, patch) => {
              setAttachments((prev) =>
                prev.map((item) =>
                  item.id === id ? { ...item, ...patch } : item,
                ),
              );
            }}
            onValidationError={(msg) => setUploadError(msg)}
          />

          <textarea
            ref={textareaRef}
            rows={1}
            dir="auto"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isStreaming}
            aria-label={t("chat.composerPlaceholder")}
            placeholder={t("chat.composerPlaceholder")}
            className="max-h-32 min-h-[32px] min-w-0 flex-1 resize-none bg-transparent py-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed"
          />

          {isStreaming ? (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={stopStreaming}
              className="shrink-0 gap-1.5"
            >
              <Square className="size-3 fill-current" />
              <span>{t("chat.stopGenerating")}</span>
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              onClick={() => void handleSubmit()}
              disabled={
                (!input.trim() && attachments.length === 0) ||
                hasUploadingAttachment
              }
              className="shrink-0 gap-1.5"
            >
              <Send className="size-3.5" />
              <span>{t("chat.sendButton")}</span>
            </Button>
          )}
        </div>
        <p className="mt-1.5 hidden px-1 text-[11px] text-muted-foreground sm:block">
          {t("chat.keyboardHint")}
        </p>
      </div>
    </div>
  );
}
