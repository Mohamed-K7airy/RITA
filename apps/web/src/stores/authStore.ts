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
const DEMO_KEY = "rita.demoMode";

export interface GetStartedDraft {
  goal: string;
  niche: Business["niche"];
  stage: Business["stage"];
  currency: SupportedCurrency;
}

const DEMO_USER: User = {
  _id: "usr_demo_01",
  email: "founder@nilecommerce.eg",
  fullName: "Karim Mansour",
  phone: "+201012345678",
  preferredLocale: "en",
};

const DEMO_ORG: Organization = {
  _id: "org_demo_01",
  name: "Nile Commerce Co.",
  countryCode: "EG",
  defaultCurrency: "EGP",
  defaultLocale: "en",
  timezone: "Africa/Cairo",
  weekStartsOn: 6,
  planCode: "founding_package",
  planLimits: {
    maxBusinesses: 2,
    maxMembers: 10,
    reportsPerMonth: 60,
    aiMessagesPerMonth: 1500,
  },
};

const DEMO_BUSINESS: Business = {
  _id: "biz_demo_01",
  organizationId: "org_demo_01",
  name: "Nile Apparel Storefront",
  niche: "ecommerce",
  country: "EG",
  baseCurrency: "EGP",
  locale: "en",
  stage: "growth",
  bottleneck: "high_return_rate",
  channelsUsed: ["acquisition", "retargeting", "whatsapp_reactivation"],
  profileVersion: 4,
};

interface AuthState {
  status: "idle" | "loading" | "authenticated" | "unauthenticated";
  isDemo: boolean;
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
  enterDemoMode: (draft?: Partial<GetStartedDraft>) => void;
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
  isDemo: false,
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
    const { isDemo, role, permissions } = get();
    if (isDemo || role === "owner") return true;
    return permissions.includes(perm);
  },

  exitSession: () => {
    disconnectSocket();
    safeRemoveStorage(DEMO_KEY);
    set({
      status: "unauthenticated",
      isDemo: false,
      user: null,
      organization: null,
      role: null,
      permissions: [],
      organizations: [],
      businesses: [],
      activeBusinessId: null,
    });
  },

  enterDemoMode: (draft) => {
    safeSetStorage(DEMO_KEY, "true");
    const biz: Business = {
      ...DEMO_BUSINESS,
      niche: draft?.niche ?? DEMO_BUSINESS.niche,
      stage: draft?.stage ?? DEMO_BUSINESS.stage,
      baseCurrency: draft?.currency ?? DEMO_BUSINESS.baseCurrency,
    };
    const org: Organization = {
      ...DEMO_ORG,
      defaultCurrency: biz.baseCurrency,
    };
    set({
      status: "authenticated",
      isDemo: true,
      user: DEMO_USER,
      organization: org,
      role: "owner",
      permissions: ["*"],
      organizations: [
        {
          organizationId: org._id,
          organization: org,
          name: org.name,
          role: "owner",
          status: "active",
        },
      ],
      businesses: [biz],
      activeBusinessId: biz._id,
    });
  },

  refreshBusinesses: async () => {
    if (get().isDemo) return;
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
    safeRemoveStorage(DEMO_KEY);
    const org = data.organization ?? data.activeOrganization ?? null;
    set({
      status: "authenticated",
      isDemo: false,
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

    if (safeGetStorage(DEMO_KEY) === "true") {
      get().enterDemoMode(get().getStartedDraft ?? undefined);
      return;
    }

    try {
      const data = await authApi.me();
      await get().applySession(data);
    } catch {
      set({ status: "unauthenticated", isDemo: false, user: null });
    }
  },

  switchOrganization: async (organizationId) => {
    if (get().isDemo) return;
    const data = await authApi.switchOrganization(organizationId);
    await get().applySession(data);
  },

  logout: async (allSessions = false) => {
    if (!get().isDemo) {
      try {
        await authApi.logout(allSessions);
      } catch {
        // Proceed with local cleanup even if session already expired
      }
    }
    get().exitSession();
  },
}));

// Register global 401 handler cleanly
setUnauthorizedHandler(() => {
  const st = useAuthStore.getState();
  if (!st.isDemo && st.status === "authenticated") {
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
