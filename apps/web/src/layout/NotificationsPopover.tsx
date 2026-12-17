import { useEffect, useState } from "react";
import { Bell, Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { governanceApi } from "@/api/services";
import { getSocket, type NotificationPushEvent } from "@/api/socket";
import type { NotificationItem, SupportedLocale } from "@/api/types";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatSafeDate } from "@/lib/formatters";
import { useAuthStore } from "@/stores/authStore";

export function NotificationsPopover() {
  const { t, i18n } = useTranslation();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";
  const isDemo = useAuthStore((s) => s.isDemo);
  const status = useAuthStore((s) => s.status);

  const [items, setItems] = useState<NotificationItem[]>([]);

  useEffect(() => {
    if (status !== "authenticated" || isDemo) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await governanceApi.listNotifications({ limit: 12 });
        if (!cancelled) setItems(res.notifications ?? []);
      } catch {
        // Ignore silent fetch error
      }
    })();

    const sock = getSocket();
    const onNew = (evt: NotificationPushEvent) => {
      setItems((prev) => [
        {
          _id: evt.notificationId,
          type: evt.type,
          titleKey: evt.titleKey,
          readAt: null,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
    };
    sock.on("notification:new", onNew);
    return () => {
      cancelled = true;
      sock.off("notification:new", onNew);
    };
  }, [status, isDemo]);

  const unreadCount = items.filter((n) => !n.readAt).length;

  const markRead = async (id: string) => {
    setItems((prev) =>
      prev.map((n) =>
        n._id === id ? { ...n, readAt: new Date().toISOString() } : n,
      ),
    );
    if (!isDemo) {
      try {
        await governanceApi.markNotificationRead(id);
      } catch {
        // Ignore
      }
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t("nav.notifications")}
          title={t("nav.notifications")}
          className="relative size-8"
        >
          <Bell className="size-4" />
          {unreadCount > 0 && (
            <span className="absolute end-1.5 top-1.5 flex size-2 rounded-full bg-accent-blue" />
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 p-2">
        <div className="mb-1.5 flex items-center justify-between px-2 py-1">
          <span className="text-xs font-semibold text-foreground">
            {t("nav.notifications")}
          </span>
          {unreadCount > 0 && (
            <span className="font-mono text-[11px] text-accent-blue">
              {unreadCount}
            </span>
          )}
        </div>

        {items.length === 0 ? (
          <p className="px-2 py-5 text-center text-xs text-muted-foreground">
            {t("common.none")}
          </p>
        ) : (
          <div className="max-h-64 space-y-1 overflow-y-auto">
            {items.map((item) => (
              <div
                key={item._id}
                className="flex items-start justify-between gap-2 rounded-lg border border-border bg-surface p-2.5 text-start text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="truncate font-medium text-foreground">
                    {item.title || item.titleKey || item.type}
                  </p>
                  <p className="font-mono text-[10px] text-muted-foreground">
                    {formatSafeDate(item.createdAt, locale, {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </p>
                </div>
                {!item.readAt && (
                  <button
                    type="button"
                    onClick={() => void markRead(item._id)}
                    aria-label="Mark read"
                    className="rounded p-1 text-accent-blue hover:bg-secondary cursor-pointer"
                  >
                    <Check className="size-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
