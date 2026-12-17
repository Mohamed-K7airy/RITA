import { Check, History, Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useStreamStore } from "@/stream/streamStore";

export function ChatHistoryMenu() {
  const { t } = useTranslation();
  const sessions = useStreamStore((s) => s.sessions);
  const activeSessionId = useStreamStore((s) => s.activeSessionId);
  const createSession = useStreamStore((s) => s.createSession);
  const selectSession = useStreamStore((s) => s.selectSession);
  const deleteSession = useStreamStore((s) => s.deleteSession);

  return (
    <div className="flex items-center gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("chat.historyLabel")}
            className="size-8"
          >
            <History className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <div className="px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t("chat.historyLabel")}
          </div>
          {sessions.map((session) => {
            const isActive = session.id === activeSessionId;
            return (
              <DropdownMenuItem
                key={session.id}
                onSelect={() => selectSession(session.id)}
                className="flex items-center justify-between gap-2"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <Check
                    className={`size-3.5 shrink-0 ${
                      isActive ? "text-brand-blue opacity-100" : "opacity-0"
                    }`}
                  />
                  <span className="truncate">
                    {session.title || t("chat.untitledSession")}
                  </span>
                </div>
                {sessions.length > 1 && (
                  <button
                    type="button"
                    aria-label={t("chat.deleteSession")}
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteSession(session.id);
                    }}
                    className="rounded p-1 text-muted-foreground hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="size-3" />
                  </button>
                )}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={createSession}
        aria-label={t("chat.newSession")}
        className="size-8"
      >
        <Plus className="size-4" />
      </Button>
    </div>
  );
}
