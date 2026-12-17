import { create } from "zustand";
import type {
  ActionPlanItem,
  ActionStatus,
  SupportedLocale,
  ThreeStepPlan,
} from "@/api/contracts";
import {
  loadMockActionPlan,
  saveMockActionPlan,
} from "@/api/mocks/actionPlanMockAdapter";

interface ActionPlanState {
  plan: ThreeStepPlan;
  isSaving: boolean;
  expandedStepId: string | null;
  highlightedGlossaryTermId: string | null;
  lastSavedAt: string | null;

  setExpandedStepId: (stepId: string | null) => void;
  setHighlightedGlossaryTermId: (termId: string | null) => void;
  updateStepStatus: (stepId: string, status: ActionStatus) => Promise<void>;
  toggleSubStep: (stepId: string, subStepId: string) => Promise<void>;
  updateStepDetails: (
    stepId: string,
    locale: SupportedLocale,
    patch: {
      title: string;
      description: string;
      expected_outcome: string;
      owner_note: string;
    },
  ) => Promise<void>;
}

function updateStepsTuple(
  steps: ThreeStepPlan["steps"],
  stepId: string,
  updater: (item: ActionPlanItem) => ActionPlanItem,
): ThreeStepPlan["steps"] {
  return steps.map((item) =>
    item.step_id === stepId ? updater(item) : item,
  ) as ThreeStepPlan["steps"];
}

export const useActionPlanStore = create<ActionPlanState>((set, get) => ({
  plan: loadMockActionPlan(),
  isSaving: false,
  expandedStepId: "act_01",
  highlightedGlossaryTermId: null,
  lastSavedAt: null,

  setExpandedStepId: (stepId) => set({ expandedStepId: stepId }),
  setHighlightedGlossaryTermId: (termId) =>
    set({ highlightedGlossaryTermId: termId }),

  updateStepStatus: async (stepId, status) => {
    set({ isSaving: true });
    const now = new Date().toISOString();
    const nextPlan: ThreeStepPlan = {
      ...get().plan,
      steps: updateStepsTuple(get().plan.steps, stepId, (item) => ({
        ...item,
        status,
        updated_at: now,
      })),
    };
    const saved = await saveMockActionPlan(nextPlan);
    set({ plan: saved, isSaving: false, lastSavedAt: saved.updated_at });
  },

  toggleSubStep: async (stepId, subStepId) => {
    set({ isSaving: true });
    const now = new Date().toISOString();
    const nextPlan: ThreeStepPlan = {
      ...get().plan,
      steps: updateStepsTuple(get().plan.steps, stepId, (item) => {
        const nextSubSteps = item.implementation_steps.map((sub) =>
          sub.id === subStepId ? { ...sub, done: !sub.done } : sub,
        );
        const allDone = nextSubSteps.every((s) => s.done);
        const anyDone = nextSubSteps.some((s) => s.done);
        const inferredStatus: ActionStatus = allDone
          ? "completed"
          : anyDone
            ? "in_progress"
            : item.status;
        return {
          ...item,
          status: inferredStatus,
          implementation_steps: nextSubSteps,
          updated_at: now,
        };
      }),
    };
    const saved = await saveMockActionPlan(nextPlan);
    set({ plan: saved, isSaving: false, lastSavedAt: saved.updated_at });
  },

  updateStepDetails: async (stepId, locale, patch) => {
    set({ isSaving: true });
    const now = new Date().toISOString();
    const nextPlan: ThreeStepPlan = {
      ...get().plan,
      steps: updateStepsTuple(get().plan.steps, stepId, (item) => ({
        ...item,
        title: { ...item.title, [locale]: patch.title.trim() },
        description: { ...item.description, [locale]: patch.description.trim() },
        expected_outcome: {
          ...item.expected_outcome,
          [locale]: patch.expected_outcome.trim(),
        },
        owner_note: patch.owner_note.trim(),
        updated_at: now,
      })),
    };
    const saved = await saveMockActionPlan(nextPlan);
    set({ plan: saved, isSaving: false, lastSavedAt: saved.updated_at });
  },
}));
