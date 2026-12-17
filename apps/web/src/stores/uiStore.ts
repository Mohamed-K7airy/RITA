import { create } from "zustand";
import type { SupportedCurrency } from "@/api/contracts";

export type WorkbenchTab =
  | "profile"
  | "simulator"
  | "plan"
  | "reports"
  | "tracking";
export type MobileActivePane = "chat" | WorkbenchTab;

interface UiState {
  activeTab: WorkbenchTab;
  mobilePane: MobileActivePane;
  currency: SupportedCurrency;
  showDesignSystem: boolean;
  isFeedbackOpen: boolean;
  updatedTabs: Record<WorkbenchTab, boolean>;
  setActiveTab: (tab: WorkbenchTab) => void;
  setMobilePane: (pane: MobileActivePane) => void;
  setCurrency: (currency: SupportedCurrency) => void;
  setShowDesignSystem: (open: boolean) => void;
  setFeedbackOpen: (open: boolean) => void;
  markTabUpdated: (tab: WorkbenchTab, hasUpdate: boolean) => void;
}

export const useUiStore = create<UiState>((set) => ({
  activeTab: "profile",
  mobilePane: "chat",
  currency: "USD",
  showDesignSystem: false,
  isFeedbackOpen: false,
  updatedTabs: {
    profile: false,
    simulator: false,
    plan: false,
    reports: false,
    tracking: false,
  },
  setActiveTab: (tab) =>
    set((state) => ({
      activeTab: tab,
      mobilePane: tab,
      updatedTabs: { ...state.updatedTabs, [tab]: false },
    })),
  setMobilePane: (pane) =>
    set((state) => ({
      mobilePane: pane,
      activeTab: pane === "chat" ? state.activeTab : pane,
      updatedTabs:
        pane === "chat"
          ? state.updatedTabs
          : { ...state.updatedTabs, [pane]: false },
    })),
  setCurrency: (currency) => set({ currency }),
  setShowDesignSystem: (open) => set({ showDesignSystem: open }),
  setFeedbackOpen: (open) => set({ isFeedbackOpen: open }),
  markTabUpdated: (tab, hasUpdate) =>
    set((state) => ({
      updatedTabs: { ...state.updatedTabs, [tab]: hasUpdate },
    })),
}));
