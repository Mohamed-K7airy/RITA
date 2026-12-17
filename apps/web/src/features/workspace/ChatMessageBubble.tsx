import { useState } from "react";
import {
  Check,
  Copy,
  FileSpreadsheet,
  FileText,
  ShieldCheck,
  Sparkles,
  StopCircle,
  ThumbsDown,
  ThumbsUp,
  User,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { SupportedLocale } from "@/api/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/design-system/components/ErrorState";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/stores/uiStore";
import { MarkdownBlockRenderer } from "@/stream/MarkdownBlockRenderer";
import type { ChatMessage } from "@/stream/streamStore";
import { trackEvent } from "@/telemetry/telemetryClient";

interface ChatMessageBubbleProps {
  message: ChatMessage;
  onRetry?: () => void;
}

export function ChatMessageBubble({
  message,
  onRetry,
}: ChatMessageBubbleProps) {
  const { t, i18n } = useTranslation();
  const [copied, setCopied] = useState(false);
  const [rating, setRating] = useState<"helpful" | "not_helpful" | null>(null);
  const setActiveTab = useUiStore((s) => s.setActiveTab);
  const isUser = message.role === "user";
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";
  const isArabic = locale === "ar";

  const handleRate = (value: "helpful" | "not_helpful") => {
    if (rating !== null) return;
    setRating(value);
    trackEvent(
      {
        name: "response_rated",
        properties: { rating: value, locale },
      },
      message.id,
    );
  };

  const handleCopy = async () => {
    if (!message.content) return;
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div
      className={cn(
        "flex gap-2.5",
        isUser ? "flex-row-reverse" : "flex-row",
      )}
    >
      <div
        className={cn(
          "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border shadow-2xs",
          isUser
            ? "border-slate-200 bg-secondary text-foreground"
            : "border-brand-navy bg-brand-navy text-white",
        )}
      >
        {isUser ? (
          <User className="size-3.5" />
        ) : (
          <Sparkles className="size-3.5" />
        )}
      </div>

      <div
        className={cn(
          "min-w-0 max-w-[88%] space-y-2",
          isUser ? "items-end" : "items-start",
        )}
      >
        <div
          className={cn(
            "rounded-2xl px-3.5 py-2.5 shadow-2xs",
            isUser
              ? "rounded-se-sm bg-brand-navy text-white"
              : "rounded-ss-sm border bg-card text-foreground",
          )}
        >
          {message.attachments && message.attachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {message.attachments.map((file) => (
                <div
                  key={file.id}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px]",
                    isUser
                      ? "border-white/20 bg-white/10 text-white"
                      : "border-border bg-secondary text-foreground",
                  )}
                >
                  <FileSpreadsheet className="size-3.5 shrink-0" />
                  <span className="max-w-[160px] truncate font-medium">
                    {file.name}
                  </span>
                  {file.summaryEn && (
                    <span className="hidden opacity-80 sm:inline">
                      · {isArabic ? file.summaryAr : file.summaryEn}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {isUser ? (
            <p dir="auto" className="whitespace-pre-wrap text-start text-sm leading-relaxed">
              {message.content}
            </p>
          ) : message.status === "error" ? (
            <ErrorState
              title={t("chat.streamErrorTitle")}
              description={message.errorMessage || t("states.errorDescription")}
              onRetry={onRetry}
            />
          ) : message.content ? (
            <MarkdownBlockRenderer
              content={message.content}
              isStreaming={message.status === "streaming"}
            />
          ) : (
            <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
              <span className="size-2 animate-bounce rounded-full bg-brand-blue" />
              <span>{t("chat.thinking")}</span>
            </div>
          )}
        </div>

        {/* Assistant Metadata Footer */}
        {!isUser && message.status !== "streaming" && message.content && (
          <div className="flex flex-wrap items-center gap-2 px-1 text-[11px] text-muted-foreground">
            {message.trustVerified && (
              <Badge
                variant="outline"
                className="gap-1 border-emerald-200 bg-emerald-50 text-[11px] text-emerald-800"
              >
                <ShieldCheck className="size-3" />
                <span>
                  {t("chat.trustVerified", {
                    count: message.trustVerified.verified_numbers,
                  })}
                </span>
              </Badge>
            )}

            {message.status === "aborted" && (
              <Badge
                variant="outline"
                className="gap-1 border-amber-200 bg-amber-50 text-[11px] text-amber-800"
              >
                <StopCircle className="size-3" />
                <span>{t("chat.stoppedBadge")}</span>
              </Badge>
            )}

            {typeof message.latencyMs === "number" && (
              <span className="font-mono tabular-nums" dir="ltr">
                {(message.latencyMs / 1000).toFixed(1)}s
              </span>
            )}

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void handleCopy()}
              className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
            >
              {copied ? (
                <>
                  <Check className="size-3 text-emerald-600" />
                  <span>{t("chat.copied")}</span>
                </>
              ) : (
                <>
                  <Copy className="size-3" />
                  <span>{t("chat.copy")}</span>
                </>
              )}
            </Button>

            {message.reportReady && message.status === "done" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setActiveTab("reports")}
                className="h-6 gap-1 border-blue-200 bg-accent/60 px-2 text-[11px] text-accent-foreground hover:bg-accent"
              >
                <FileText className="size-3" />
                <span>{t("chat.openReport")}</span>
              </Button>
            )}

            <div className="ms-auto flex items-center gap-1">
              {rating ? (
                <span className="text-[11px] text-emerald-700">
                  {t("chat.feedbackThanks")}
                </span>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t("chat.rateHelpful")}
                    onClick={() => handleRate("helpful")}
                    className="size-6 text-muted-foreground hover:text-emerald-700"
                  >
                    <ThumbsUp className="size-3" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t("chat.rateNotHelpful")}
                    onClick={() => handleRate("not_helpful")}
                    className="size-6 text-muted-foreground hover:text-rose-600"
                  >
                    <ThumbsDown className="size-3" />
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
