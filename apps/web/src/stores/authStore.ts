import { create } from "zustand";
import { authApi, businessApi } from "@/api/services";
import { setUnauthorizedHandler } from "@/api/http";
import { connectSocket, disconnectSocket } from "@/api/socket";
import type {
  AuthSessionData,
  Business,
  Organization,
  OrgMembershipSummary,
  OrgRole,
  SupportedCurrency,
  SupportedLocale,
  User,
} from "@/api/types";
import { safeGetStorage, safeRemoveStorage, safeSetStorage } from "@/lib/storage";

const ACTIVE_BIZ_KEY = "rita.activeBusinessId";
const LEGACY_DEMO_KEY = "rita.demoMode";

export interface GetStartedDraft {
  goal: string;
  niche: Business["niche"];
  stage: Business["stage"];
  currency: SupportedCurrency;
}

interface AuthState {
  status: "idle" | "loading" | "authenticated" | "unauthenticated";
  user: User | null;
  organization: Organization | null;
  role: OrgRole | null;
  permissions: string[];
  organizations: OrgMembershipSummary[];
  businesses: Business[];
  activeBusinessId: string | null;
  getStartedDraft: GetStartedDraft | null;

  hydrate: () => Promise<void>;
  applySession: (data: AuthSessionData) => Promise<void>;
  exitSession: () => void;
  logout: (allSessions?: boolean) => Promise<void>;
  switchOrganization: (organizationId: string) => Promise<void>;
  refreshBusinesses: () => Promise<void>;
  setActiveBusinessId: (id: string) => void;
  setGetStartedDraft: (draft: GetStartedDraft | null) => void;
  hasPermission: (perm: string) => boolean;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: "idle",
  user: null,
  organization: null,
  role: null,
  permissions: [],
  organizations: [],
  businesses: [],
  activeBusinessId: safeGetStorage(ACTIVE_BIZ_KEY),
  getStartedDraft: null,

  setGetStartedDraft: (draft) => set({ getStartedDraft: draft }),

  setActiveBusinessId: (id) => {
    safeSetStorage(ACTIVE_BIZ_KEY, id);
    set({ activeBusinessId: id });
  },

  hasPermission: (perm) => {
    const { role, permissions } = get();
    if (role === "owner") return true;
    return permissions.includes(perm);
  },

  exitSession: () => {
    disconnectSocket();
    safeRemoveStorage(LEGACY_DEMO_KEY);
    set({
      status: "unauthenticated",
      user: null,
      organization: null,
      role: null,
      permissions: [],
      organizations: [],
      businesses: [],
      activeBusinessId: null,
    });
  },

  refreshBusinesses: async () => {
    try {
      const res = await businessApi.list();
      const list = res.businesses ?? [];
      const current = get().activeBusinessId;
      const validCurrent = list.some((b) => b._id === current)
        ? current
        : (list[0]?._id ?? null);
      if (validCurrent) safeSetStorage(ACTIVE_BIZ_KEY, validCurrent);
      set({ businesses: list, activeBusinessId: validCurrent });
    } catch {
      // Keep current state on transient failure
    }
  },

  applySession: async (data) => {
    safeRemoveStorage(LEGACY_DEMO_KEY);
    const org = data.organization ?? data.activeOrganization ?? null;
    set({
      status: "authenticated",
      user: data.user ?? get().user,
      organization: org,
      role: data.role,
      permissions: data.permissions ?? [],
      organizations: data.organizations ?? get().organizations,
    });
    if (org?._id) {
      connectSocket(org._id);
    }
    await get().refreshBusinesses();
  },

  hydrate: async () => {
    if (get().status === "loading") return;
    set({ status: "loading" });
    safeRemoveStorage(LEGACY_DEMO_KEY);

    try {
      const data = await authApi.me();
      await get().applySession(data);
    } catch {
      set({ status: "unauthenticated", user: null });
    }
  },

  switchOrganization: async (organizationId) => {
    const data = await authApi.switchOrganization(organizationId);
    await get().applySession(data);
  },

  logout: async (allSessions = false) => {
    try {
      await authApi.logout(allSessions);
    } catch {
      // Proceed with local cleanup even if session already expired
    }
    get().exitSession();
  },
}));

// Register global 401 handler cleanly
setUnauthorizedHandler(() => {
  const st = useAuthStore.getState();
  if (st.status === "authenticated") {
    st.exitSession();
  }
});

export function selectActiveBusiness(state: AuthState): Business | null {
  return (
    state.businesses.find((b) => b._id === state.activeBusinessId) ??
    state.businesses[0] ??
    null
  );
}

export function getActiveLocale(lang: string): SupportedLocale {
  return lang === "ar" ? "ar" : "en";
}
