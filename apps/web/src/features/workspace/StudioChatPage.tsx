import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  FileSpreadsheet,
  ListChecks,
  Loader2,
  PanelRight,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  TrendingUp,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { chatApi } from "@/api/services";
import { getSocket } from "@/api/socket";
import type {
  AsyncJob,
  ChatMessage,
  OrModelId,
  SalesUpload,
  SupportedLocale,
} from "@/api/types";
import { ErrorAlert } from "@/components/common/FeedbackStates";
import { RitaAvatar } from "@/components/common/RitaAvatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChatMessagesSkeleton } from "@/components/ui/skeleton";
import { NativeSelect } from "@/components/ui/input";
import { CreateBusinessDialog } from "@/layout/CreateBusinessDialog";
import { OR_MODELS } from "@/lib/taxonomy";
import { cn } from "@/lib/utils";
import { validateSalesFile } from "@/lib/validation";
import { selectActiveBusiness, useAuthStore } from "@/stores/authStore";
import { MarkdownBlockRenderer } from "@/stream/MarkdownBlockRenderer";
import { useStreamStore } from "@/stream/streamStore";
import type { ChatMode } from "@/stream/types";

const QUICK_CHIPS = [
  { id: "budget", icon: Cpu, tint: "text-emerald-500" },
  { id: "cod", icon: TrendingUp, tint: "text-sky-500" },
  { id: "scenarios", icon: BarChart3, tint: "text-indigo-500" },
  { id: "margin", icon: ShieldCheck, tint: "text-amber-500" },
  { id: "plan", icon: ListChecks, tint: "text-accent-blue" },
] as const;

type ShelfTab = "businesses" | "scenarios" | "playbooks";

function MessageItem({
  msg,
  disabled,
  onRetry,
  onEdit,
  onRegenerate,
}: {
  msg: ChatMessage;
  disabled: boolean;
  onRetry: () => void;
  onEdit: (newContent: string) => void;
  onRegenerate: () => void;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(msg.content);
  const [rating, setRating] = useState<"up" | "down" | null>(null);
  const isUser = msg.role === "user";

  const verifiedCount = msg.trust?.verifiedNumbers ?? 0;
  const unverifiedCount = msg.trust?.unverifiedNumbers ?? 0;
  const trustFailed =
    unverifiedCount > 0 ||
    msg.trust?.passed === false ||
    msg.trust?.state === "failed";

  const handleCopy = async () => {
    if (!msg.content) return;
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked
    }
  };

  const handleStartEdit = () => {
    setDraft(msg.content);
    setEditing(true);
  };

  const handleSubmitEdit = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    setEditing(false);
    onEdit(trimmed);
  };

  return (
    <div className={cn("flex gap-3", isUser ? "justify-end" : "justify-start")}>
      {!isUser && <RitaAvatar size="sm" className="mt-0.5" />}

      <div
        className={cn(
          "min-w-0 max-w-[85%] space-y-1.5 text-start",
          isUser && (editing ? "w-full max-w-[82%]" : "max-w-[78%]"),
        )}
      >
        <div
          className={cn(
            "rounded-2xl px-4 py-3",
            isUser
              ? "rounded-se-sm bg-surface-elevated border border-border-strong text-foreground"
              : "bg-transparent px-1 py-0.5 text-foreground",
          )}
        >
          {isUser ? (
            editing ? (
              <div className="space-y-2">
                <textarea
                  dir="auto"
                  rows={Math.min(8, Math.max(2, draft.split("\n").length + 1))}
                  value={draft}
                  autoFocus
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setEditing(false);
                      setDraft(msg.content);
                    } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                      e.preventDefault();
                      handleSubmitEdit();
                    }
                  }}
                  className="w-full resize-none rounded-lg border border-border-strong bg-background px-3 py-2 text-sm leading-relaxed text-foreground focus:border-accent-blue focus:outline-none"
                />
                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditing(false);
                      setDraft(msg.content);
                    }}
                  >
                    {t("common.cancel")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={disabled || !draft.trim()}
                    onClick={handleSubmitEdit}
                  >
                    {t("chat.saveAndSend")}
                  </Button>
                </div>
              </div>
            ) : (
              <p dir="auto" className="whitespace-pre-wrap text-sm leading-relaxed">
                {msg.content}
              </p>
            )
          ) : msg.status === "failed" ? (
            <ErrorAlert
              message={msg.error?.message || "Failed to stream response"}
              onRetry={onRegenerate}
            />
          ) : msg.content ? (
            <MarkdownBlockRenderer
              content={msg.content}
              isStreaming={msg.status === "streaming"}
            />
          ) : msg.status === "streaming" ? (
            <div className="flex items-center gap-1.5 py-2" aria-label="Rita is typing">
              <span className="size-2 animate-bounce rounded-full bg-accent-blue/70 [animation-delay:-0.2s]" />
              <span className="size-2 animate-bounce rounded-full bg-accent-blue/70 [animation-delay:-0.1s]" />
              <span className="size-2 animate-bounce rounded-full bg-accent-blue/70" />
            </div>
          ) : (
            <ErrorAlert
              message={t("chat.emptyResponseError")}
              onRetry={onRegenerate}
            />
          )}
        </div>

        {/* User Message Action Bar (Copy · Edit · Regenerate) */}
        {isUser && !editing && (
          <div className="flex flex-wrap items-center justify-end gap-1 px-1 text-[11px] text-muted-foreground">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-secondary hover:text-foreground cursor-pointer"
            >
              {copied ? (
                <Check className="size-3 text-emerald-500" />
              ) : (
                <Copy className="size-3" />
              )}
              <span>{copied ? t("common.copied") : t("common.copy")}</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={handleStartEdit}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-secondary hover:text-foreground disabled:opacity-40 cursor-pointer"
            >
              <Pencil className="size-3" />
              <span>{t("chat.editMessage")}</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={onRegenerate}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-secondary hover:text-accent-blue disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className="size-3" />
              <span>{t("chat.regenerate")}</span>
            </button>
          </div>
        )}

        {/* Assistant Verification & Action Bar */}
        {!isUser && msg.status !== "streaming" && msg.content && (
          <div className="flex flex-wrap items-center gap-2 px-1 text-[11px] text-muted-foreground">
            {msg.trust && (
              <Badge variant={trustFailed ? "warning" : "success"}>
                {trustFailed ? (
                  <AlertTriangle className="size-3" />
                ) : (
                  <ShieldCheck className="size-3" />
                )}
                <span>
                  {trustFailed
                    ? t("chat.unverifiedWarning", {
                        count: unverifiedCount || 1,
                      })
                    : verifiedCount > 0
                      ? t("chat.verifiedNumbers", { count: verifiedCount })
                      : msg.trust.state || "verified"}
                </span>
              </Badge>
            )}

            {msg.piiDetected && (
              <Badge variant="accent">{t("chat.piiScrubbed")}</Badge>
            )}

            {msg.status === "aborted" && (
              <Badge variant="warning">{t("chat.aborted")}</Badge>
            )}

            {typeof msg.usage?.latencyMs === "number" && (
              <span className="font-mono tabular-nums" dir="ltr">
                {(msg.usage.latencyMs / 1000).toFixed(1)}s
              </span>
            )}

            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-secondary hover:text-foreground cursor-pointer"
            >
              {copied ? (
                <Check className="size-3 text-emerald-500" />
              ) : (
                <Copy className="size-3" />
              )}
              <span>{copied ? t("common.copied") : t("common.copy")}</span>
            </button>

            <button
              type="button"
              disabled={disabled}
              onClick={msg.status === "failed" || msg.status === "aborted" ? onRetry : onRegenerate}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-secondary hover:text-accent-blue disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className="size-3" />
              <span>
                {msg.status === "failed" || msg.status === "aborted"
                  ? t("common.retry")
                  : t("chat.regenerate")}
              </span>
            </button>

            <div className="ms-auto flex items-center gap-1">
              <button
                type="button"
                aria-label="Helpful"
                onClick={() => setRating("up")}
                className={cn(
                  "rounded p-1 hover:bg-secondary cursor-pointer",
                  rating === "up" && "text-emerald-500",
                )}
              >
                <ThumbsUp className="size-3.5" />
              </button>
              <button
                type="button"
                aria-label="Not helpful"
                onClick={() => setRating("down")}
                className={cn(
                  "rounded p-1 hover:bg-secondary cursor-pointer",
                  rating === "down" && "text-rose-500",
                )}
              >
                <ThumbsDown className="size-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function StudioChatPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";

  const activeBusiness = useAuthStore(selectActiveBusiness);
  const businesses = useAuthStore((s) => s.businesses);

  const activeConversationId = useStreamStore((s) => s.activeConversationId);
  const messagesMap = useStreamStore((s) => s.messagesByConversation);
  const isStreaming = useStreamStore((s) => s.isStreaming);
  const isLoadingMessages = useStreamStore((s) => s.isLoadingMessages);
  const mode = useStreamStore((s) => s.mode);
  const pipelineSteps = useStreamStore((s) => s.pipelineSteps);
  const lastError = useStreamStore((s) => s.lastError);
  const socketConnected = useStreamStore((s) => s.socketConnected);
  const setMode = useStreamStore((s) => s.setMode);
  const sendMessage = useStreamStore((s) => s.sendMessage);
  const stopStreaming = useStreamStore((s) => s.stopStreaming);
  const retryLastFailed = useStreamStore((s) => s.retryLastFailed);
  const editMessageAndResend = useStreamStore((s) => s.editMessageAndResend);
  const regenerateMessage = useStreamStore((s) => s.regenerateMessage);

  const [input, setInput] = useState("");
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [pipelineExpanded, setPipelineExpanded] = useState(true);
  const [selectedOrModel, setSelectedOrModel] =
    useState<OrModelId>("budget_allocation");
  const [shelfTab, setShelfTab] = useState<ShelfTab>("businesses");
  const [isPinned, setIsPinned] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploads, setUploads] = useState<SalesUpload[]>([]);
  const [jobs, setJobs] = useState<AsyncJob[]>([]);
  const [createBizOpen, setCreateBizOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const messages = useMemo(
    () => (activeConversationId ? (messagesMap[activeConversationId] ?? []) : []),
    [activeConversationId, messagesMap],
  );
  const hasConversation = messages.length > 0 || isLoadingMessages;

  // Auto-grow prompt textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 148)}px`;
  }, [input]);

  // Smart Scroll Anchoring during 60fps streaming
  useEffect(() => {
    if (!isPinned || !scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, isPinned]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    setIsPinned(true);
  }, []);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    setIsPinned(distance < 56);
  };

  // Load uploads & async jobs when Inspector is open + listen to Socket.IO job events
  useEffect(() => {
    if (!activeBusiness?._id || !inspectorOpen) return;
    let cancelled = false;
    const fetchJobsAndUploads = async () => {
      try {
        const [uRes, jRes] = await Promise.all([
          chatApi.listUploads(activeBusiness._id),
          chatApi.listJobs(activeBusiness._id),
        ]);
        if (!cancelled) {
          setUploads(uRes.uploads ?? []);
          setJobs(jRes.jobs ?? []);
        }
      } catch {
        // Ignore transient error
      }
    };
    void fetchJobsAndUploads();

    const sock = getSocket();
    const onJobUpdate = () => void fetchJobsAndUploads();
    sock.on("job:completed", onJobUpdate);
    sock.on("job:failed", onJobUpdate);
    return () => {
      cancelled = true;
      sock.off("job:completed", onJobUpdate);
      sock.off("job:failed", onJobUpdate);
    };
  }, [activeBusiness?._id, inspectorOpen]);

  const handleSend = async (overridePrompt?: string) => {
    if (!activeBusiness) {
      setCreateBizOpen(true);
      return;
    }
    const text = (overridePrompt ?? input).trim();
    if (!text || isStreaming) return;
    setInput("");
    setIsPinned(true);
    await sendMessage({
      businessId: activeBusiness._id,
      prompt: text,
      locale,
    });
  };

  const handleSuggest = () => {
    const keys = ["budget", "cod", "scenarios", "margin", "plan"] as const;
    const pick = keys[Math.floor(Math.random() * keys.length)]!;
    setInput(t(`chat.chipPrompts.${pick}`));
    textareaRef.current?.focus();
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !activeBusiness) return;

    const errType = validateSalesFile(file);
    if (errType === "invalid_type") {
      setUploadError(t("chat.uploadInvalid"));
      return;
    }
    if (errType === "too_large") {
      setUploadError(t("chat.uploadTooLarge"));
      return;
    }

    setUploadError(null);
    setUploadNotice(null);
    setUploading(true);
    try {
      const res = await chatApi.uploadSalesFile(activeBusiness._id, file);
      setUploads((prev) => [res.upload, ...prev]);
      if (res.job) setJobs((prev) => [res.job!, ...prev]);
      setUploadNotice(t("chat.uploadedOk"));
      setInspectorOpen(true);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const promptBox = (
    <div className="w-full">
      {uploadError && <ErrorAlert message={uploadError} className="mb-2" />}
      {uploadNotice && (
        <div className="mb-2 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-500">
          <FileSpreadsheet className="size-3.5 shrink-0" />
          <span>{uploadNotice}</span>
        </div>
      )}
      {lastError && (
        <ErrorAlert
          message={lastError}
          onRetry={
            activeBusiness
              ? () => void retryLastFailed(activeBusiness._id, locale)
              : undefined
          }
          className="mb-2"
        />
      )}

      <div className="studio-prompt-glow rounded-2xl border border-border-strong bg-surface-elevated p-3 transition-shadow focus-within:border-accent-blue/60">
        <textarea
          ref={textareaRef}
          rows={hasConversation ? 1 : 2}
          dir="auto"
          value={input}
          disabled={isStreaming}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void handleSend();
            }
          }}
          placeholder={t("chat.placeholder")}
          aria-label={t("chat.placeholder")}
          className="max-h-36 min-h-[36px] w-full resize-none bg-transparent px-1.5 py-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none disabled:opacity-60"
        />

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          {/* Left: Attach CSV/XLSX */}
          <div className="flex items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx"
              onChange={(e) => void handleFilePick(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={isStreaming || uploading || !activeBusiness}
              onClick={() => fileInputRef.current?.click()}
              title={t("chat.uploadCsv")}
              aria-label={t("chat.uploadCsv")}
              className="flex size-8 items-center justify-center rounded-full border border-border-strong bg-surface text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 cursor-pointer"
            >
              {uploading ? (
                <Loader2 className="size-4 animate-spin text-accent-blue" />
              ) : (
                <Plus className="size-4" />
              )}
            </button>
          </div>

          {/* Right: Mode Selector + Suggest + Send/Stop */}
          <div className="flex items-center gap-2">
            <NativeSelect
              value={mode}
              onChange={(e) => setMode(e.target.value as ChatMode)}
              aria-label="Chat mode"
              className="h-8 w-auto rounded-full border-border bg-transparent px-3 text-xs text-muted-foreground"
            >
              <option value="deep_or">{t("chat.modes.deep_or")}</option>
              <option value="fast">{t("chat.modes.fast")}</option>
              <option value="diagnostic">{t("chat.modes.diagnostic")}</option>
            </NativeSelect>

            {!hasConversation && (
              <button
                type="button"
                onClick={handleSuggest}
                className="hidden items-center gap-1 rounded-full px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground sm:inline-flex cursor-pointer"
              >
                <Sparkles className="size-3.5 text-accent-blue" />
                <span>{t("chat.suggest")}</span>
              </button>
            )}

            {isStreaming ? (
              <button
                type="button"
                onClick={stopStreaming}
                aria-label={t("chat.stop")}
                className="flex size-8 items-center justify-center rounded-full bg-destructive text-white transition-transform hover:scale-105 cursor-pointer"
              >
                <Square className="size-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!input.trim()}
                onClick={() => void handleSend()}
                aria-label="Send"
                className={cn(
                  "flex size-8 items-center justify-center rounded-full transition-all cursor-pointer",
                  input.trim()
                    ? "bg-accent-blue text-white hover:scale-105"
                    : "bg-secondary text-muted-foreground opacity-60",
                )}
              >
                <ArrowUp className="size-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 w-full">
      {/* Center Chat Hub / Live Stream Column */}
      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* Subtle Top Utility Strip */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "size-2 rounded-full",
                socketConnected ? "bg-emerald-500" : "bg-amber-500",
              )}
            />
            <span className="text-[11px] font-medium text-muted-foreground">
              {socketConnected ? t("chat.socketLive") : t("chat.socketOffline")}
            </span>
          </div>

          <Button
            type="button"
            variant={inspectorOpen ? "secondary" : "ghost"}
            size="icon"
            onClick={() => setInspectorOpen((v) => !v)}
            aria-label={t("chat.inspectorTitle")}
            title={t("chat.inspectorTitle")}
            className="size-8"
          >
            <PanelRight className="size-4" />
          </Button>
        </div>

        {/* Empty State: Exact Google AI Studio Centered Prompt Hub (Image 6) */}
        {!hasConversation ? (
          <div className="flex min-h-0 flex-1 flex-col justify-between overflow-y-auto px-4 py-8 sm:px-8">
            <div className="mx-auto my-auto flex w-full max-w-2xl flex-col items-center gap-6 text-center">
              {/* Announcement Pill with Rita Logo */}
              <div className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-medium text-foreground shadow-xs">
                <RitaAvatar size="xs" />
                <span>{t("chat.heroBadge")}</span>
              </div>

              <h1 className="text-3xl font-semibold tracking-[-0.025em] text-foreground sm:text-4xl">
                {t("chat.heroTitle")}
              </h1>

              {!activeBusiness ? (
                <div className="w-full rounded-2xl border border-border bg-surface p-6 text-center">
                  <p className="text-sm text-muted-foreground">
                    {t("chat.createBusinessFirst")}
                  </p>
                  <Button
                    size="pill"
                    onClick={() => setCreateBizOpen(true)}
                    className="mt-4"
                  >
                    <Building2 className="size-4" />
                    <span>{t("chat.createBusinessBtn")}</span>
                  </Button>
                </div>
              ) : (
                <>
                  {promptBox}

                  {/* Horizontal Quick Action Chips (Image 6) */}
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {QUICK_CHIPS.map(({ id, icon: Icon, tint }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() =>
                          void handleSend(t(`chat.chipPrompts.${id}`))
                        }
                        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-medium text-foreground/90 transition-all hover:border-border-strong hover:bg-surface-elevated cursor-pointer"
                      >
                        <Icon className={cn("size-3.5", tint)} />
                        <span>{t(`chat.chips.${id}`)}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Bottom Studio Exploration Shelf (Image 6 bottom) */}
            <div className="mx-auto mt-10 w-full max-w-4xl rounded-2xl border border-border bg-surface p-4 text-start">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1">
                  {(["businesses", "scenarios", "playbooks"] as const).map(
                    (tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setShelfTab(tab)}
                        className={cn(
                          "rounded-lg px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
                          shelfTab === tab
                            ? "bg-surface-elevated text-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {t(`chat.shelf.${tab}`)}
                      </button>
                    ),
                  )}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      shelfTab === "businesses"
                        ? "/app/profile"
                        : shelfTab === "scenarios"
                          ? "/app/simulator"
                          : "/app/plan",
                    )
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <span>{t("chat.shelf.browseAll")}</span>
                  <ChevronRight className="size-3.5 rtl:rotate-180" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {shelfTab === "businesses" &&
                  businesses.slice(0, 3).map((biz) => (
                    <button
                      key={biz._id}
                      type="button"
                      onClick={() => navigate("/app/profile")}
                      className="rounded-xl border border-border bg-card p-3.5 text-start transition-colors hover:border-border-strong cursor-pointer"
                    >
                      <p className="truncate text-xs font-semibold text-foreground">
                        {biz.name}
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                        {biz.baseCurrency} · {t(`taxonomy.niches.${biz.niche}`)}
                      </p>
                    </button>
                  ))}

                {shelfTab === "scenarios" &&
                  OR_MODELS.slice(0, 3).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => navigate("/app/simulator")}
                      className="rounded-xl border border-border bg-card p-3.5 text-start transition-colors hover:border-border-strong cursor-pointer"
                    >
                      <p className="text-xs font-semibold text-foreground">
                        {t(`taxonomy.orModels.${m}`)}
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-accent-blue">
                        {m}
                      </p>
                    </button>
                  ))}

                {shelfTab === "playbooks" &&
                  [
                    {
                      id: "cod-whatsapp",
                      title:
                        locale === "ar"
                          ? "تأكيد طلبات COD عبر واتساب"
                          : "COD WhatsApp Confirmation",
                      tag: "field_tested",
                    },
                    {
                      id: "meta-shift",
                      title:
                        locale === "ar"
                          ? "إعادة توزيع ميزانية إعادة الاستهداف"
                          : "Meta Retargeting Budget Shift",
                      tag: "field_tested",
                    },
                    {
                      id: "moq-guard",
                      title:
                        locale === "ar"
                          ? "حماية سيولة المخزون والـ MOQ"
                          : "Inventory MOQ Cashflow Guard",
                      tag: "expert_reviewed",
                    },
                  ].map((pb) => (
                    <button
                      key={pb.id}
                      type="button"
                      onClick={() => navigate("/app/plan")}
                      className="rounded-xl border border-border bg-card p-3.5 text-start transition-colors hover:border-border-strong cursor-pointer"
                    >
                      <p className="text-xs font-semibold text-foreground">
                        {pb.title}
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-emerald-500">
                        {pb.tag}
                      </p>
                    </button>
                  ))}
              </div>
            </div>
          </div>
        ) : (
          /* Active Streaming Thread View */
          <>
            <div
              ref={scrollRef}
              onScroll={handleScroll}
              className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8"
            >
              <div className="mx-auto max-w-3xl space-y-6">
                {isLoadingMessages ? (
                  <ChatMessagesSkeleton />
                ) : (
                  <>
                    {/* Live Pipeline / Reasoning Pill (AI Studio "Thought" Collapsible) */}
                    {pipelineSteps.length > 0 && (
                      <div className="rounded-xl border border-border bg-surface px-3.5 py-2 text-start text-xs">
                        <button
                          type="button"
                          onClick={() => setPipelineExpanded((v) => !v)}
                          className="flex w-full items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-2 font-medium text-foreground">
                            {isStreaming ? (
                              <Loader2 className="size-3.5 animate-spin text-accent-blue" />
                            ) : (
                              <ShieldCheck className="size-3.5 text-emerald-500" />
                            )}
                            <span>{t("chat.thoughtLabel")}</span>
                          </span>
                          <ChevronDown
                            className={cn(
                              "size-3.5 text-muted-foreground transition-transform",
                              pipelineExpanded && "rotate-180",
                            )}
                          />
                        </button>
                        {pipelineExpanded && (
                          <div className="mt-2 space-y-1 border-t border-border pt-2">
                            {pipelineSteps.map((st, idx) => (
                              <div
                                key={`${st.step}_${idx}`}
                                className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground"
                              >
                                <span className="inline-flex items-center gap-1.5">
                                  {st.status === "running" ? (
                                    <Loader2 className="size-3 animate-spin text-accent-blue" />
                                  ) : (
                                    <Check className="size-3 text-emerald-500" />
                                  )}
                                  <span>
                                    {locale === "ar" ? st.labelAr : st.labelEn}
                                  </span>
                                </span>
                                {st.latencyMs ? (
                                  <span className="font-mono" dir="ltr">
                                    {(st.latencyMs / 1000).toFixed(1)}s
                                  </span>
                                ) : null}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {messages.map((msg) => (
                      <MessageItem
                        key={msg._id}
                        msg={msg}
                        disabled={isStreaming}
                        onRetry={() =>
                          activeBusiness &&
                          void retryLastFailed(activeBusiness._id, locale)
                        }
                        onEdit={(newContent) =>
                          activeBusiness &&
                          void editMessageAndResend({
                            businessId: activeBusiness._id,
                            messageId: msg._id,
                            content: newContent,
                            locale,
                          })
                        }
                        onRegenerate={() =>
                          activeBusiness &&
                          void regenerateMessage({
                            businessId: activeBusiness._id,
                            messageId: msg._id,
                            locale,
                          })
                        }
                      />
                    ))}
                  </>
                )}
              </div>
            </div>

            <div className="relative shrink-0 border-t border-border/60 bg-background/90 px-4 py-3 backdrop-blur-sm sm:px-8">
              {!isPinned && (
                <div className="pointer-events-none absolute inset-x-0 bottom-full z-10 mb-2 flex justify-center">
                  <Button
                    type="button"
                    size="pill"
                    variant="secondary"
                    onClick={() => scrollToBottom("smooth")}
                    className="pointer-events-auto border border-border-strong shadow-lg"
                  >
                    <ArrowDown className="size-3.5 text-accent-blue" />
                    <span>{t("chat.jumpToLive")}</span>
                  </Button>
                </div>
              )}
              <div className="mx-auto max-w-3xl">{promptBox}</div>
            </div>
          </>
        )}
      </div>

      {/* Collapsible Right Studio Inspector Panel (Image 1) */}
      {inspectorOpen && (
        <aside className="hidden w-[280px] shrink-0 overflow-y-auto border-s border-border bg-surface p-4 text-start xl:block">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-xs font-semibold text-foreground">
              {t("chat.inspectorTitle")}
            </h2>
            <Badge variant="outline" className="font-mono text-[10px]">
              Rita Core
            </Badge>
          </div>

          <div className="space-y-4">
            {activeBusiness && (
              <div className="rounded-xl border border-border bg-card p-3 space-y-1">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {t("chat.activeBusiness")}
                </p>
                <p className="text-xs font-semibold text-foreground">
                  {activeBusiness.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground">
                  {activeBusiness.baseCurrency} ·{" "}
                  {t(`taxonomy.niches.${activeBusiness.niche}`)} ·{" "}
                  {t(`taxonomy.stages.${activeBusiness.stage}`)}
                </p>
              </div>
            )}

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-muted-foreground">
                {t("chat.activeOrModel")}
              </p>
              <NativeSelect
                value={selectedOrModel}
                onChange={(e) =>
                  setSelectedOrModel(e.target.value as OrModelId)
                }
                className="text-xs"
              >
                {OR_MODELS.map((m) => (
                  <option key={m} value={m}>
                    {t(`taxonomy.orModels.${m}`)}
                  </option>
                ))}
              </NativeSelect>
            </div>

            <div className="space-y-2 border-t border-border pt-3">
              <p className="text-[11px] font-semibold text-muted-foreground">
                {t("chat.pipelineTools")}
              </p>
              {[
                "Financial Engine",
                "Operations Research",
                "Playbook Filter",
                "PII Scrubber & Trust Gate",
              ].map((tool) => (
                <div
                  key={tool}
                  className="flex items-center justify-between text-xs"
                >
                  <span className="text-muted-foreground">{tool}</span>
                  <span className="inline-flex h-4 w-7 items-center justify-end rounded-full bg-accent-blue p-0.5">
                    <span className="size-3 rounded-full bg-white" />
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-2 border-t border-border pt-3">
              <p className="text-[11px] font-semibold text-muted-foreground">
                {t("chat.recentUploads")}
              </p>
              {uploads.length === 0 && jobs.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  {t("chat.noUploads")}
                </p>
              ) : (
                <div className="space-y-1.5">
                  {uploads.slice(0, 5).map((u) => (
                    <div
                      key={u._id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-2 text-[11px]"
                    >
                      <span className="truncate font-medium text-foreground">
                        {u.originalName}
                      </span>
                      <Badge variant="secondary" className="text-[9px]">
                        {u.status}
                      </Badge>
                    </div>
                  ))}
                  {jobs.slice(0, 3).map((j) => (
                    <div
                      key={j._id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5 font-mono text-[10px]"
                    >
                      <span className="truncate text-muted-foreground">
                        {j.type}
                      </span>
                      <Badge
                        variant={
                          j.status === "completed"
                            ? "success"
                            : j.status === "failed"
                              ? "danger"
                              : "accent"
                        }
                        className="text-[9px]"
                      >
                        {j.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </aside>
      )}

      <CreateBusinessDialog
        open={createBizOpen}
        onOpenChange={setCreateBizOpen}
      />
    </div>
  );
}
