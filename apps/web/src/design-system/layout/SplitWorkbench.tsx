import type { ReactNode } from "react";
import {
  Building2,
  FileText,
  ListChecks,
  MessageSquare,
  SlidersHorizontal,
  TrendingUp,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  useUiStore,
  type MobileActivePane,
  type WorkbenchTab,
} from "@/stores/uiStore";

interface SplitWorkbenchProps {
  chatPane: ReactNode;
  profilePane: ReactNode;
  simulatorPane: ReactNode;
  planPane: ReactNode;
  reportsPane: ReactNode;
  trackingPane: ReactNode;
}

const WORKBENCH_TABS: Array<{
  id: WorkbenchTab;
  labelKey: `nav.${WorkbenchTab}`;
  icon: typeof Building2;
}> = [
  { id: "profile", labelKey: "nav.profile", icon: Building2 },
  { id: "simulator", labelKey: "nav.simulator", icon: SlidersHorizontal },
  { id: "plan", labelKey: "nav.plan", icon: ListChecks },
  { id: "reports", labelKey: "nav.reports", icon: FileText },
  { id: "tracking", labelKey: "nav.tracking", icon: TrendingUp },
];

export function SplitWorkbench({
  chatPane,
  profilePane,
  simulatorPane,
  planPane,
  reportsPane,
  trackingPane,
}: SplitWorkbenchProps) {
  const { t, i18n } = useTranslation();
  const dir = i18n.language === "ar" ? "rtl" : "ltr";
  const activeTab = useUiStore((s) => s.activeTab);
  const mobilePane = useUiStore((s) => s.mobilePane);
  const updatedTabs = useUiStore((s) => s.updatedTabs);
  const setActiveTab = useUiStore((s) => s.setActiveTab);
  const setMobilePane = useUiStore((s) => s.setMobilePane);

  const renderActiveWorkbenchPane = () => {
    switch (activeTab) {
      case "profile":
        return profilePane;
      case "simulator":
        return simulatorPane;
      case "plan":
        return planPane;
      case "reports":
        return reportsPane;
      case "tracking":
        return trackingPane;
    }
  };

  const mobileItems: Array<{
    id: MobileActivePane;
    labelKey: `nav.${MobileActivePane}`;
    icon: typeof MessageSquare;
    hasUpdate: boolean;
  }> = [
    { id: "chat", labelKey: "nav.chat", icon: MessageSquare, hasUpdate: false },
    ...WORKBENCH_TABS.map((tab) => ({
      id: tab.id as MobileActivePane,
      labelKey: tab.labelKey,
      icon: tab.icon,
      hasUpdate: updatedTabs[tab.id],
    })),
  ];

  return (
    <div className="mx-auto flex h-[calc(100dvh-3.5rem)] max-w-[1600px] flex-col">
      {/* Desktop 42% / 58% Split-Screen Workbench (Rita Tech Doc §5.2) */}
      <div className="hidden min-h-0 flex-1 lg:grid lg:grid-cols-[42fr_58fr]">
        <section
          aria-label={t("nav.chat")}
          className="print-hide flex min-h-0 flex-col border-e bg-card"
        >
          {chatPane}
        </section>

        <section
          aria-label={t(`nav.${activeTab}`)}
          className="flex min-h-0 min-w-0 flex-col bg-background"
        >
          <div className="print-hide border-b bg-card/70 px-5 py-2.5">
            <Tabs
              dir={dir}
              value={activeTab}
              onValueChange={(val) => setActiveTab(val as WorkbenchTab)}
            >
              <TabsList className="w-full justify-start overflow-x-auto">
                {WORKBENCH_TABS.map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <TabsTrigger key={tab.id} value={tab.id} className="gap-1.5">
                      <Icon className="size-3.5" />
                      <span>{t(tab.labelKey)}</span>
                      {updatedTabs[tab.id] && (
                        <span
                          aria-label={t("nav.mobileUpdatedHint")}
                          className="size-2 rounded-full bg-brand-blue"
                        />
                      )}
                    </TabsTrigger>
                  );
                })}
              </TabsList>
            </Tabs>
          </div>

          <div
            key={activeTab}
            className="animate-rita-enter min-h-0 flex-1 overflow-y-auto p-5"
          >
            {renderActiveWorkbenchPane()}
          </div>
        </section>
      </div>

      {/* Mobile & Tablet Single-Pane View + Bottom Navigation */}
      <div className="flex min-h-0 flex-1 flex-col lg:hidden">
        <div className="min-h-0 flex-1 overflow-y-auto">
          {mobilePane === "chat" ? (
            <div className="flex h-full min-h-0 flex-col bg-card">{chatPane}</div>
          ) : (
            <div className="p-4">{renderActiveWorkbenchPane()}</div>
          )}
        </div>

        <nav
          aria-label={t("app.name")}
          className="print-hide shrink-0 border-t bg-card/95 backdrop-blur-sm"
        >
          <div className="grid grid-cols-6">
            {mobileItems.map((item) => {
              const Icon = item.icon;
              const isActive = mobilePane === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setMobilePane(item.id)}
                  className={cn(
                    "relative flex flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium transition-colors cursor-pointer",
                    isActive
                      ? "text-brand-blue"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <div className="relative">
                    <Icon className="size-4" />
                    {item.hasUpdate && (
                      <span className="absolute -end-1 -top-1 flex size-2">
                        <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand-blue opacity-75" />
                        <span className="relative inline-flex size-2 rounded-full bg-brand-blue" />
                      </span>
                    )}
                  </div>
                  <span className="max-w-full truncate px-1">
                    {t(item.labelKey)}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}
