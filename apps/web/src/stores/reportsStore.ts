import { create } from "zustand";
import type {
  ReportExportRecord,
  ReportFormat,
  ReportSectionKey,
  SupportedLocale,
} from "@/api/contracts";
import {
  loadMockExportHistory,
  persistMockExportHistory,
  runMockReportExport,
} from "@/api/mocks/reportsMockAdapter";
import { useActionPlanStore } from "@/stores/actionPlanStore";
import { useProfileStore } from "@/stores/profileStore";
import { useWorkbenchStore } from "@/stores/workbenchStore";

const ALL_SECTIONS: ReportSectionKey[] = [
  "executive_summary",
  "financial_scenarios",
  "or_optimization",
  "action_plan",
  "provenance_footnotes",
];

const ONBOARDING_DONE_KEY = "rita.onboarding.completed.v1";

function loadOnboardingCompleted(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(ONBOARDING_DONE_KEY) === "true";
}

interface ReportsAndOnboardingState {
  reportLocale: SupportedLocale;
  selectedSections: ReportSectionKey[];
  isExporting: ReportFormat | null;
  exportHistory: ReportExportRecord[];
  lastExportedRecord: ReportExportRecord | null;

  onboardingCompleted: boolean;
  isOnboardingOpen: boolean;

  setReportLocale: (locale: SupportedLocale) => void;
  toggleSection: (section: ReportSectionKey) => void;
  exportReport: (format: ReportFormat) => Promise<void>;
  setOnboardingOpen: (open: boolean) => void;
  markOnboardingCompleted: () => void;
}

export const useReportsStore = create<ReportsAndOnboardingState>((set, get) => ({
  reportLocale: "en",
  selectedSections: ALL_SECTIONS,
  isExporting: null,
  exportHistory: loadMockExportHistory(),
  lastExportedRecord: null,

  onboardingCompleted: loadOnboardingCompleted(),
  isOnboardingOpen: false,

  setReportLocale: (locale) => set({ reportLocale: locale }),

  toggleSection: (section) =>
    set((state) => {
      const exists = state.selectedSections.includes(section);
      if (exists && state.selectedSections.length === 1) {
        return state; // Keep at least one section enabled
      }
      const next = exists
        ? state.selectedSections.filter((s) => s !== section)
        : [...state.selectedSections, section];
      return { selectedSections: next };
    }),

  exportReport: async (format) => {
    if (get().isExporting) return;
    set({ isExporting: format });

    const profile = useProfileStore.getState().profile;
    const compute = useWorkbenchStore.getState().computeResult;
    const optimize = useWorkbenchStore.getState().optimizeResult;
    const plan = useActionPlanStore.getState().plan;

    try {
      const record = await runMockReportExport({
        request: {
          business_id: profile.business_id,
          format,
          locale: get().reportLocale,
          sections: get().selectedSections,
        },
        profile,
        compute,
        optimize,
        plan,
      });

      const nextHistory = [record, ...get().exportHistory].slice(0, 10);
      persistMockExportHistory(nextHistory);
      set({
        isExporting: null,
        exportHistory: nextHistory,
        lastExportedRecord: record,
      });
    } catch {
      set({ isExporting: null });
    }
  },

  setOnboardingOpen: (open) => set({ isOnboardingOpen: open }),

  markOnboardingCompleted: () => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(ONBOARDING_DONE_KEY, "true");
    }
    set({ onboardingCompleted: true, isOnboardingOpen: false });
  },
}));
