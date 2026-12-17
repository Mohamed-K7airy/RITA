import { create } from "zustand";
import type {
  ChannelKey,
  ComputeResponse,
  OptimizeResponse,
  OrModelId,
  SavedScenarioConfig,
  ScenarioPresetId,
  SupportedCurrency,
  WorkbenchScenarioInputs,
} from "@/api/contracts";
import {
  DEFAULT_WORKBENCH_INPUTS,
  loadSavedScenarios,
  persistSavedScenarios,
  PRESET_INPUTS,
  runMockCompute,
  runMockOptimize,
} from "@/api/mocks/workbenchMockAdapter";

export type WorkbenchSubSection =
  | "dashboard"
  | "budget"
  | "or_workbench"
  | "scenarios";

interface WorkbenchState {
  activeSection: WorkbenchSubSection;
  selectedModel: OrModelId;
  inputs: WorkbenchScenarioInputs;
  computeResult: ComputeResponse;
  optimizeResult: OptimizeResponse;
  savedScenarios: SavedScenarioConfig[];

  setActiveSection: (section: WorkbenchSubSection) => void;
  setSelectedModel: (model: OrModelId, currency: SupportedCurrency) => void;
  updateInputs: (
    patch: Partial<WorkbenchScenarioInputs>,
    currency: SupportedCurrency,
  ) => void;
  updateChannelAmount: (
    channel: ChannelKey,
    amount: number,
    currency: SupportedCurrency,
  ) => void;
  applyPreset: (preset: ScenarioPresetId, currency: SupportedCurrency) => void;
  applyOptimalSplit: (currency: SupportedCurrency) => void;
  resetScenario: (currency: SupportedCurrency) => void;
  saveScenario: (name: string) => void;
  loadScenario: (id: string, currency: SupportedCurrency) => void;
  deleteScenario: (id: string) => void;
  syncCurrency: (currency: SupportedCurrency) => void;
}

const initialCompute = runMockCompute(DEFAULT_WORKBENCH_INPUTS, "USD");
const initialOptimize = runMockOptimize(
  "budget_allocation",
  DEFAULT_WORKBENCH_INPUTS,
  initialCompute,
);

export const useWorkbenchStore = create<WorkbenchState>((set, get) => {
  const recompute = (
    nextInputs: WorkbenchScenarioInputs,
    nextModel: OrModelId,
    currency: SupportedCurrency,
  ) => {
    const computeResult = runMockCompute(nextInputs, currency);
    const optimizeResult = runMockOptimize(nextModel, nextInputs, computeResult);
    set({
      inputs: nextInputs,
      selectedModel: nextModel,
      computeResult,
      optimizeResult,
    });
  };

  return {
    activeSection: "dashboard",
    selectedModel: "budget_allocation",
    inputs: DEFAULT_WORKBENCH_INPUTS,
    computeResult: initialCompute,
    optimizeResult: initialOptimize,
    savedScenarios: loadSavedScenarios(),

    setActiveSection: (section) => set({ activeSection: section }),

    setSelectedModel: (model, currency) => {
      recompute(get().inputs, model, currency);
    },

    updateInputs: (patch, currency) => {
      const nextInputs = { ...get().inputs, ...patch };
      recompute(nextInputs, get().selectedModel, currency);
    },

    updateChannelAmount: (channel, amount, currency) => {
      const safe = Math.max(0, Math.round(amount));
      const nextInputs: WorkbenchScenarioInputs = {
        ...get().inputs,
        channels: {
          ...get().inputs.channels,
          [channel]: safe,
        },
      };
      recompute(nextInputs, get().selectedModel, currency);
    },

    applyPreset: (preset, currency) => {
      recompute(PRESET_INPUTS[preset], get().selectedModel, currency);
    },

    applyOptimalSplit: (currency) => {
      const allocations = get().optimizeResult.allocations;
      const nextChannels = { ...get().inputs.channels };
      for (const item of allocations) {
        nextChannels[item.channel] = item.optimal;
      }
      recompute(
        { ...get().inputs, channels: nextChannels },
        get().selectedModel,
        currency,
      );
    },

    resetScenario: (currency) => {
      recompute(DEFAULT_WORKBENCH_INPUTS, "budget_allocation", currency);
    },

    saveScenario: (name) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const entry: SavedScenarioConfig = {
        id: `scn_${Date.now().toString(36)}`,
        name: trimmed,
        created_at: new Date().toISOString(),
        inputs: {
          ...get().inputs,
          channels: { ...get().inputs.channels },
        },
      };
      const next = [entry, ...get().savedScenarios];
      persistSavedScenarios(next);
      set({ savedScenarios: next });
    },

    loadScenario: (id, currency) => {
      const target = get().savedScenarios.find((s) => s.id === id);
      if (!target) return;
      recompute(target.inputs, get().selectedModel, currency);
    },

    deleteScenario: (id) => {
      const next = get().savedScenarios.filter((s) => s.id !== id);
      persistSavedScenarios(next);
      set({ savedScenarios: next });
    },

    syncCurrency: (currency) => {
      recompute(get().inputs, get().selectedModel, currency);
    },
  };
});
