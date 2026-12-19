import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Building2,
  ChevronDown,
  FileText,
  Gift,
  History,
  ListChecks,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { LanguageToggle } from "@/components/common/LanguageToggle";
import { RitaAvatar } from "@/components/common/RitaAvatar";
import { ThemeToggle } from "@/components/common/ThemeToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CreateBusinessDialog } from "@/layout/CreateBusinessDialog";
import { NotificationsPopover } from "@/layout/NotificationsPopover";
import { ListRowsSkeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { selectActiveBusiness, useAuthStore } from "@/stores/authStore";
import { useStreamStore } from "@/stream/streamStore";

const NAV_ITEMS = [
  { to: "/app/chat", icon: MessageSquare, labelKey: "nav.chat" },
  { to: "/app/profile", icon: Building2, labelKey: "nav.profile" },
  { to: "/app/simulator", icon: SlidersHorizontal, labelKey: "nav.simulator" },
  { to: "/app/plan", icon: ListChecks, labelKey: "nav.plan" },
  { to: "/app/reports", icon: FileText, labelKey: "nav.reports" },
  { to: "/app/tracking", icon: TrendingUp, labelKey: "nav.tracking" },
] as const;

/**
 * Single-Mount Responsive Rita Studio Shell (Google AI Studio Rail Architecture).
 * Never duplicates <Outlet /> across desktop/mobile trees.
 */
export function StudioShell() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();

  const user = useAuthStore((s) => s.user);
  const organization = useAuthStore((s) => s.organization);
  const organizations = useAuthStore((s) => s.organizations);
  const businesses = useAuthStore((s) => s.businesses);
  const activeBusiness = useAuthStore(selectActiveBusiness);
  const setActiveBusinessId = useAuthStore((s) => s.setActiveBusinessId);
  const switchOrganization = useAuthStore((s) => s.switchOrganization);

  const conversations = useStreamStore((s) => s.conversations);
  const isLoadingList = useStreamStore((s) => s.isLoadingList);
  const activeConversationId = useStreamStore((s) => s.activeConversationId);
  const loadConversations = useStreamStore((s) => s.loadConversations);
  const selectConversation = useStreamStore((s) => s.selectConversation);
  const startNewChat = useStreamStore((s) => s.startNewChat);
  const deleteConversation = useStreamStore((s) => s.deleteConversation);

  const [collapsed, setCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [createBizOpen, setCreateBizOpen] = useState(false);

  useEffect(() => {
    if (activeBusiness?._id) {
      void loadConversations(activeBusiness._id);
    }
  }, [activeBusiness?._id, loadConversations]);

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileDrawerOpen(false);
  }, [location.pathname]);

  const handleNewChat = () => {
    startNewChat();
    navigate("/app/chat");
  };

  const handleOpenConversation = (convId: string) => {
    if (!activeBusiness) return;
    void selectConversation(activeBusiness._id, convId);
    navigate("/app/chat");
  };

  const sidebarBody = (
    <div className="flex h-full flex-col bg-surface text-start">
      {/* Brand Row */}
      <div
        className={cn(
          "flex h-14 shrink-0 items-center border-b border-border",
          collapsed ? "justify-center px-2" : "justify-between px-3.5",
        )}
      >
        <button
          type="button"
          onClick={handleNewChat}
          title={collapsed ? t("app.name") : undefined}
          className="flex min-w-0 items-center gap-2.5 cursor-pointer"
        >
          <RitaAvatar size="sm" />
          {!collapsed && (
            <span className="truncate text-sm font-bold tracking-tight text-foreground">
              {t("app.name")}
            </span>
          )}
        </button>

        {!collapsed && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setCollapsed(true)}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
            className="hidden size-7 lg:inline-flex"
          >
            <PanelLeftClose className="size-4 rtl:rotate-180" />
          </Button>
        )}

        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => setMobileDrawerOpen(false)}
          aria-label={t("common.close")}
          className="size-7 lg:hidden"
        >
          <X className="size-4" />
        </Button>
      </div>

      {/* Business & Org Switcher */}
      {!collapsed && (
        <div className="border-b border-border px-3 py-2.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-card px-2.5 py-2 text-start text-xs transition-colors hover:border-border-strong cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-foreground">
                    {activeBusiness?.name || organization?.name || t("app.shortName")}
                  </p>
                  <p className="truncate font-mono text-[10px] text-muted-foreground">
                    {activeBusiness
                      ? `${activeBusiness.baseCurrency} · ${t(`taxonomy.niches.${activeBusiness.niche}`)}`
                      : t("chat.createBusinessFirst")}
                  </p>
                </div>
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {t("nav.myBusinesses")}
              </div>
              {businesses.map((biz) => (
                <DropdownMenuItem
                  key={biz._id}
                  onSelect={() => setActiveBusinessId(biz._id)}
                  className="justify-between"
                >
                  <span className="truncate">{biz.name}</span>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {biz.baseCurrency}
                  </span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onSelect={() => setCreateBizOpen(true)}>
                <Plus className="size-3.5 text-accent-blue" />
                <span>{t("chat.createBusinessBtn")}</span>
              </DropdownMenuItem>

              {organizations.length > 1 && (
                <>
                  <DropdownMenuSeparator />
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {t("settings.tabs.org")}
                  </div>
                  {organizations.map((m) => (
                    <DropdownMenuItem
                      key={m.organizationId}
                      onSelect={() => void switchOrganization(m.organizationId)}
                    >
                      <span className="truncate">
                        {m.organization?.name || m.name || m.organizationId}
                      </span>
                    </DropdownMenuItem>
                  ))}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      {/* Scrollable Nav + Recent History */}
      <div className="flex-1 space-y-5 overflow-y-auto px-2.5 py-3">
        {collapsed && (
          <div className="hidden justify-center lg:flex">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setCollapsed(false)}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="size-9 rounded-xl text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
            >
              <PanelLeftOpen className="size-4 rtl:rotate-180" />
            </Button>
          </div>
        )}

        {/* EXPLORE Section */}
        <div className="space-y-1">
          {!collapsed && (
            <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t("nav.explore")}
            </p>
          )}
          {NAV_ITEMS.map(({ to, icon: Icon, labelKey }) => (
            <NavLink
              key={to}
              to={to}
              title={collapsed ? t(labelKey) : undefined}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium transition-colors",
                  collapsed && "justify-center px-0",
                  isActive
                    ? "bg-surface-elevated text-foreground shadow-2xs ring-1 ring-border"
                    : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
                )
              }
            >
              <Icon className="size-4 shrink-0" />
              {!collapsed && <span className="truncate">{t(labelKey)}</span>}
            </NavLink>
          ))}
        </div>

        {/* WORKSPACE: + New Chat & Recent Chats */}
        <div className="space-y-1.5">
          {!collapsed && (
            <p className="px-2.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t("nav.workspace")}
            </p>
          )}

          <button
            type="button"
            onClick={handleNewChat}
            title={collapsed ? t("nav.newChat") : undefined}
            className={cn(
              "flex w-full items-center gap-2 rounded-xl border border-border-strong bg-surface-elevated px-2.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-secondary cursor-pointer",
              collapsed && "justify-center px-0",
            )}
          >
            <Plus className="size-4 shrink-0 text-accent-blue" />
            {!collapsed && <span>{t("nav.newChat")}</span>}
          </button>

          {!collapsed && isLoadingList && conversations.length === 0 && (
            <div className="pt-1">
              <div className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-medium text-muted-foreground">
                <History className="size-3" />
                <span>{t("nav.history")}</span>
              </div>
              <ListRowsSkeleton count={4} />
            </div>
          )}

          {!collapsed && conversations.length > 0 && (
            <div className="space-y-0.5 pt-1">
              <div className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-medium text-muted-foreground">
                <History className="size-3" />
                <span>{t("nav.history")}</span>
              </div>
              {conversations.slice(0, 6).map((conv) => {
                const isSelected =
                  conv._id === activeConversationId &&
                  location.pathname === "/app/chat";
                return (
                  <div
                    key={conv._id}
                    className={cn(
                      "group flex items-center justify-between gap-1 rounded-lg px-2.5 py-1.5 text-xs transition-colors",
                      isSelected
                        ? "bg-secondary text-foreground"
                        : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => handleOpenConversation(conv._id)}
                      className="min-w-0 flex-1 truncate text-start cursor-pointer"
                    >
                      {conv.title || t("nav.newChat")}
                    </button>
                    <button
                      type="button"
                      aria-label={t("common.delete")}
                      onClick={() =>
                        activeBusiness &&
                        void deleteConversation(activeBusiness._id, conv._id)
                      }
                      className="opacity-0 transition-opacity group-hover:opacity-100 rounded p-0.5 text-muted-foreground hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Bottom AI Studio Footer: Plan Card + Utility Row + Account Pill */}
      <div className="shrink-0 space-y-2 border-t border-border p-2.5">
        {!collapsed && (
          <button
            type="button"
            onClick={() => navigate("/app/settings?tab=billing")}
            className="w-full rounded-xl border border-border bg-card p-3 text-start transition-colors hover:border-border-strong cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Gift className="size-3.5 text-accent-blue" />
                <span>{t("nav.planQuota")}</span>
              </span>
            </div>
            <p className="mt-1 font-mono text-[11px] text-muted-foreground">
              {organization?.planLimits?.aiMessagesPerMonth ?? 500} msg / mo ·{" "}
              <span className="text-accent-blue">{t("nav.upgrade")}</span>
            </p>
          </button>
        )}

        {/* Utility Icon Row */}
        <div
          className={cn(
            "flex items-center px-1",
            collapsed ? "flex-col gap-1" : "justify-between",
          )}
        >
          <NotificationsPopover />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => navigate("/app/settings")}
            aria-label={t("nav.settings")}
            title={t("nav.settings")}
            className="size-8"
          >
            <Settings className="size-4" />
          </Button>
          <ThemeToggle compact />
          <LanguageToggle compact />
        </div>

        {/* User Account Pill */}
        <button
          type="button"
          onClick={() => navigate("/app/account")}
          className={cn(
            "flex w-full items-center gap-2.5 rounded-xl border border-border bg-card px-2.5 py-2 text-start transition-colors hover:border-border-strong cursor-pointer",
            collapsed && "justify-center px-0",
          )}
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-blue/20 text-xs font-bold text-accent-blue">
            {(user?.fullName || user?.email || "R").slice(0, 1).toUpperCase()}
          </span>
          {!collapsed && (
            <>
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                {user?.email || user?.fullName}
              </span>
              <Badge variant="secondary" className="shrink-0 font-mono text-[10px]">
                {organization?.planCode === "weekly_followup" ? "PRO" : "MVP"}
              </Badge>
            </>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <div className="print-flow flex h-dvh w-full overflow-hidden bg-background text-foreground">
      {/* Desktop Left Sidebar */}
      <aside
        className={cn(
          "print-hide hidden shrink-0 border-e border-border transition-[width] duration-200 lg:block",
          collapsed ? "w-[68px]" : "w-[248px]",
        )}
      >
        {sidebarBody}
      </aside>

      {/* Mobile Overlay Drawer */}
      {mobileDrawerOpen && (
        <div className="print-hide fixed inset-0 z-50 flex lg:hidden">
          <div className="w-[264px] max-w-[82vw] border-e border-border shadow-2xl">
            {sidebarBody}
          </div>
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={() => setMobileDrawerOpen(false)}
            className="flex-1 bg-black/55 backdrop-blur-[1px]"
          />
        </div>
      )}

      {/* Single-Mount Main Content Stage */}
      <div className="print-flow flex min-w-0 flex-1 flex-col">
        {/* Compact Mobile Topbar */}
        <header className="print-hide flex h-12 shrink-0 items-center justify-between border-b border-border bg-surface px-3 lg:hidden">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open menu"
              className="size-8"
            >
              <Menu className="size-4" />
            </Button>
            <RitaAvatar size="xs" />
            <span className="text-xs font-bold">{t("app.name")}</span>
          </div>
          <div className="flex items-center gap-1">
            <ThemeToggle compact />
            <LanguageToggle compact />
          </div>
        </header>

        <main className="print-flow min-h-0 flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>

      <CreateBusinessDialog
        open={createBizOpen}
        onOpenChange={setCreateBizOpen}
      />
    </div>
  );
}
