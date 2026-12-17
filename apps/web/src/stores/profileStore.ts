import { create } from "zustand";
import type {
  BusinessAssumptions,
  BusinessOverview,
  DiagnosticState,
  Fact,
  LivingBusinessProfile,
  ProvenanceType,
} from "@/api/contracts";
import {
  loadMockProfile,
  saveMockProfile,
} from "@/api/mocks/profileMockAdapter";
import type { ProfilePatchPayload } from "@/stream/types";

interface ProfileStoreState {
  profile: LivingBusinessProfile;
  isSaving: boolean;
  isDiagnosticOpen: boolean;
  lastSavedNotice: string | null;

  setDiagnosticOpen: (open: boolean) => void;
  updateOverview: (overview: BusinessOverview) => Promise<void>;
  updateFact: (
    factId: string,
    patch: {
      value: number;
      provenance_type?: ProvenanceType;
      source_ref?: string;
    },
  ) => Promise<void>;
  updateAssumptions: (
    patch: Pick<
      BusinessAssumptions,
      "assumptions" | "constraints" | "growth_targets" | "available_budget"
    >,
  ) => Promise<void>;
  saveDiagnosticProgress: (params: {
    overview?: BusinessOverview;
    factValues?: Record<string, number>;
    assumptions?: Pick<
      BusinessAssumptions,
      "assumptions" | "constraints" | "growth_targets" | "available_budget"
    >;
    diagnostic: Partial<DiagnosticState>;
  }) => Promise<void>;
  applyStreamPatch: (patches: ProfilePatchPayload["facts_updated"]) => void;
  clearSavedNotice: () => void;
}

function todayDateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

export const useProfileStore = create<ProfileStoreState>((set, get) => ({
  profile: loadMockProfile(),
  isSaving: false,
  isDiagnosticOpen: false,
  lastSavedNotice: null,

  setDiagnosticOpen: (open) => set({ isDiagnosticOpen: open }),
  clearSavedNotice: () => set({ lastSavedNotice: null }),

  updateOverview: async (overview) => {
    set({ isSaving: true });
    const next: LivingBusinessProfile = {
      ...get().profile,
      overview,
    };
    const saved = await saveMockProfile(next);
    set({
      profile: saved,
      isSaving: false,
      lastSavedNotice: saved.last_updated_at,
    });
  },

  updateFact: async (factId, patch) => {
    set({ isSaving: true });
    const today = todayDateStamp();
    const nextFacts: Fact[] = get().profile.facts.map((fact) => {
      if (fact.fact_id !== factId) return fact;
      return {
        ...fact,
        value: patch.value,
        provenance_type: patch.provenance_type ?? "user_data",
        source_ref: patch.source_ref ?? "Living Profile — direct edit",
        as_of: today,
        version: fact.version + 1,
      };
    });
    const saved = await saveMockProfile({
      ...get().profile,
      facts: nextFacts,
    });
    set({
      profile: saved,
      isSaving: false,
      lastSavedNotice: saved.last_updated_at,
    });
  },

  updateAssumptions: async (patch) => {
    set({ isSaving: true });
    const current = get().profile.assumptions;
    const saved = await saveMockProfile({
      ...get().profile,
      assumptions: {
        ...current,
        ...patch,
        provenance_type: "user_data",
        as_of: todayDateStamp(),
        version: current.version + 1,
      },
    });
    set({
      profile: saved,
      isSaving: false,
      lastSavedNotice: saved.last_updated_at,
    });
  },

  saveDiagnosticProgress: async ({
    overview,
    factValues,
    assumptions,
    diagnostic,
  }) => {
    set({ isSaving: true });
    const current = get().profile;
    const today = todayDateStamp();

    const nextFacts = factValues
      ? current.facts.map((fact) => {
          const updatedVal = factValues[fact.key];
          if (typeof updatedVal !== "number" || updatedVal === fact.value) {
            return fact;
          }
          return {
            ...fact,
            value: updatedVal,
            provenance_type: "user_data" as const,
            source_ref: "Guided Diagnostic — owner input",
            as_of: today,
            version: fact.version + 1,
          };
        })
      : current.facts;

    const nextAssumptions = assumptions
      ? {
          ...current.assumptions,
          ...assumptions,
          provenance_type: "user_data" as const,
          as_of: today,
          version: current.assumptions.version + 1,
        }
      : current.assumptions;

    const saved = await saveMockProfile({
      ...current,
      overview: overview ?? current.overview,
      facts: nextFacts,
      assumptions: nextAssumptions,
      diagnostic: {
        ...current.diagnostic,
        ...diagnostic,
        saved_at: new Date().toISOString(),
      },
    });

    set({
      profile: saved,
      isSaving: false,
      lastSavedNotice: saved.last_updated_at,
    });
  },

  applyStreamPatch: (patches) => {
    if (patches.length === 0) return;
    const current = get().profile;
    const today = todayDateStamp();
    let nextAssumptions = current.assumptions;
    const nextFacts = [...current.facts];

    for (const patch of patches) {
      if (patch.key === "monthly_budget" && typeof patch.value === "number") {
        nextAssumptions = {
          ...nextAssumptions,
          available_budget: patch.value,
          provenance_type: patch.type,
          as_of: today,
          version: nextAssumptions.version + 1,
        };
        continue;
      }

      const idx = nextFacts.findIndex((f) => f.key === patch.key);
      if (idx >= 0) {
        const existing = nextFacts[idx]!;
        nextFacts[idx] = {
          ...existing,
          value: patch.value,
          provenance_type: patch.type,
          as_of: today,
          version: existing.version + 1,
        };
      }
    }

    const updated: LivingBusinessProfile = {
      ...current,
      facts: nextFacts,
      assumptions: nextAssumptions,
      last_updated_at: new Date().toISOString(),
    };
    set({ profile: updated });
    void saveMockProfile(updated);
  },
}));
