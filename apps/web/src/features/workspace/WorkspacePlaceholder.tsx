import { MessageSquareText, Send } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { BiDiText } from "@/design-system/components/BiDiText";
import { EmptyState } from "@/design-system/components/EmptyState";
import { StagePill } from "@/design-system/components/StagePill";

export function WorkspacePlaceholder() {
  const { t } = useTranslation();

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <div className="min-w-0 text-start">
          <h2 className="truncate text-sm font-semibold text-foreground">
            {t("chat.paneTitle")}
          </h2>
          <p className="truncate text-xs text-muted-foreground">
            {t("chat.paneSubtitle")}
          </p>
        </div>
        <StagePill stage="ready" />
      </div>

      <ScrollArea className="flex-1 px-4 py-5">
        <div className="space-y-4">
          <EmptyState
            icon={MessageSquareText}
            title={t("chat.emptyTitle")}
            description={t("chat.emptyDescription")}
            tag={t("chat.sprintTag")}
          />

          <div className="rounded-xl border bg-slate-50/80 p-4 text-start">
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t("chat.bidiSampleLabel")}
            </p>
            <BiDiText as="p" className="text-sm leading-relaxed text-foreground">
              {t("chat.bidiSampleText")}
            </BiDiText>
          </div>
        </div>
      </ScrollArea>

      <div className="border-t bg-card p-3">
        <div className="flex items-center gap-2 rounded-xl border bg-background px-3 py-2">
          <input
            type="text"
            disabled
            aria-label={t("chat.composerPlaceholder")}
            placeholder={t("chat.composerPlaceholder")}
            className="min-w-0 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed"
          />
          <Button type="button" size="sm" disabled className="gap-1.5">
            <Send className="size-3.5" />
            <span>{t("chat.sendButton")}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
