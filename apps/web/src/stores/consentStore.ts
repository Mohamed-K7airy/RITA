import { create } from "zustand";

export type TelemetryConsentStatus = "unset" | "accepted" | "declined";

const CONSENT_STORAGE_KEY = "rita.telemetry.consent.v1";

interface PersistedConsent {
  status: TelemetryConsentStatus;
  updatedAt: string | null;
}

function loadConsent(): PersistedConsent {
  if (typeof window === "undefined") {
    return { status: "unset", updatedAt: null };
  }
  try {
    const raw = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) return { status: "unset", updatedAt: null };
    const parsed = JSON.parse(raw) as Partial<PersistedConsent>;
    if (
      parsed.status === "accepted" ||
      parsed.status === "declined" ||
      parsed.status === "unset"
    ) {
      return {
        status: parsed.status,
        updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
      };
    }
  } catch {
    // Ignore malformed storage values
  }
  return { status: "unset", updatedAt: null };
}

function persistConsent(data: PersistedConsent): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore restricted storage errors
  }
}

interface ConsentState {
  status: TelemetryConsentStatus;
  updatedAt: string | null;
  isPreferencesOpen: boolean;

  acceptAnalytics: () => void;
  declineAnalytics: () => void;
  setPreferencesOpen: (open: boolean) => void;
}

const initial = loadConsent();

export const useConsentStore = create<ConsentState>((set) => ({
  status: initial.status,
  updatedAt: initial.updatedAt,
  isPreferencesOpen: false,

  acceptAnalytics: () => {
    const next: PersistedConsent = {
      status: "accepted",
      updatedAt: new Date().toISOString(),
    };
    persistConsent(next);
    set({ status: next.status, updatedAt: next.updatedAt });
  },

  declineAnalytics: () => {
    const next: PersistedConsent = {
      status: "declined",
      updatedAt: new Date().toISOString(),
    };
    persistConsent(next);
    set({ status: next.status, updatedAt: next.updatedAt });
  },

  setPreferencesOpen: (open) => set({ isPreferencesOpen: open }),
}));
