import { apiFetch, buildQuery } from "@/api/http";
import type {
  ActionPlan,
  ActivityLogRecord,
  AsyncJob,
  AuthSessionData,
  BillingSummary,
  Business,
  BusinessNiche,
  BusinessStage,
  Bottleneck,
  ChannelType,
  ChatMessage,
  CheckIn,
  Computation,
  Conversation,
  CostItem,
  DataRequestRecord,
  DecisionLog,
  Fact,
  InvitationRecord,
  MarketResearchEntry,
  MarketingChannel,
  MemberRecord,
  NotificationItem,
  Organization,
  OrgRole,
  OrModelId,
  PaginatedMeta,
  PlanStepStatus,
  Playbook,
  Product,
  RecommendedPlaybookItem,
  ReportRecord,
  SalesUpload,
  SupportedCurrency,
  SupportedLocale,
  User,
} from "@/api/types";

// ─── Auth & Users ───
export const authApi = {
  me: () => apiFetch<AuthSessionData>("/auth/me", { skipRefresh: false }),
  login: (body: { email: string; password: string }) =>
    apiFetch<AuthSessionData>("/auth/login", { method: "POST", body }),
  register: (body: {
    email: string;
    password: string;
    fullName: string;
    organizationName: string;
    preferredLocale: SupportedLocale;
    defaultCurrency: SupportedCurrency;
    timezone?: string;
    weekStartsOn?: number;
  }) => apiFetch<AuthSessionData>("/auth/register", { method: "POST", body }),
  logout: (allSessions = false) =>
    apiFetch<{ loggedOut: boolean }>("/auth/logout", {
      method: "POST",
      body: { allSessions },
    }),
  switchOrganization: (organizationId: string) =>
    apiFetch<AuthSessionData>("/auth/switch-organization", {
      method: "POST",
      body: { organizationId },
    }),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    apiFetch<{ passwordChanged: boolean }>("/auth/change-password", {
      method: "POST",
      body,
    }),
};

export const userApi = {
  getMe: () => apiFetch<User>("/users/me"),
  updateMe: (body: {
    fullName?: string;
    phone?: string;
    preferredLocale?: SupportedLocale;
  }) => apiFetch<User>("/users/me", { method: "PATCH", body }),
};

// ─── Organizations, Members, Invitations, Audit, Notifications ───
export const orgApi = {
  getCurrent: () => apiFetch<Organization>("/organizations/current"),
  updateCurrent: (body: Partial<Organization>) =>
    apiFetch<Organization>("/organizations/current", { method: "PATCH", body }),
  transferOwnership: (targetUserId: string) =>
    apiFetch<unknown>("/organizations/current/transfer-ownership", {
      method: "POST",
      body: { targetUserId },
    }),
};

export const teamApi = {
  listMembers: (params?: { page?: number; limit?: number }) =>
    apiFetch<{ members: MemberRecord[] } & PaginatedMeta>(
      `/members${buildQuery(params ?? {})}`,
    ),
  changeRole: (id: string, role: Exclude<OrgRole, "owner">) =>
    apiFetch<MemberRecord>(`/members/${id}/role`, {
      method: "PATCH",
      body: { role },
    }),
  changeStatus: (id: string, status: "active" | "suspended") =>
    apiFetch<MemberRecord>(`/members/${id}/status`, {
      method: "PATCH",
      body: { status },
    }),
  removeMember: (id: string) =>
    apiFetch<unknown>(`/members/${id}`, { method: "DELETE" }),

  listInvitations: (params?: { status?: string }) =>
    apiFetch<{ invitations: InvitationRecord[] } & PaginatedMeta>(
      `/invitations${buildQuery(params ?? {})}`,
    ),
  createInvitation: (body: { email: string; role: Exclude<OrgRole, "owner"> }) =>
    apiFetch<InvitationRecord>("/invitations", { method: "POST", body }),
  revokeInvitation: (id: string) =>
    apiFetch<unknown>(`/invitations/${id}`, { method: "DELETE" }),
  acceptInvitation: (token: string) =>
    apiFetch<unknown>("/invitations/accept", { method: "POST", body: { token } }),
};

export const billingApi = {
  getSummary: () => apiFetch<BillingSummary>("/billing"),
  checkout: (body: {
    planCode: string;
    provider?: string;
    currency?: SupportedCurrency;
    redirectionUrl?: string;
    billingData?: Record<string, string>;
  }) =>
    apiFetch<{
      provider: string;
      reference: string;
      url?: string;
      amount: string;
      currency: SupportedCurrency;
    }>("/billing/checkout", { method: "POST", body }),
  cancelSubscription: (id: string) =>
    apiFetch<unknown>(`/billing/subscriptions/${id}/cancel`, { method: "POST" }),
};

export const governanceApi = {
  listDataRequests: () =>
    apiFetch<{ requests?: DataRequestRecord[]; dataRequests?: DataRequestRecord[] }>(
      "/data-requests",
    ),
  createDataRequest: (body: {
    type: "export" | "deletion";
    scope: "organization" | "business" | "user_data";
    targetBusinessId?: string;
  }) => apiFetch<DataRequestRecord>("/data-requests", { method: "POST", body }),
  confirmDataRequest: (id: string, confirmationToken: string) =>
    apiFetch<DataRequestRecord>(`/data-requests/${id}/confirm`, {
      method: "POST",
      body: { confirmationToken },
    }),
  cancelDataRequest: (id: string) =>
    apiFetch<DataRequestRecord>(`/data-requests/${id}/cancel`, { method: "POST" }),
  getExportDownload: (id: string) =>
    apiFetch<{ url: string }>(`/data-requests/${id}/download`),

  listActivityLogs: (params?: { page?: number; limit?: number; action?: string }) =>
    apiFetch<{ logs: ActivityLogRecord[] } & PaginatedMeta>(
      `/activity-logs${buildQuery(params ?? {})}`,
    ),
  listNotifications: (params?: { unreadOnly?: boolean; limit?: number }) =>
    apiFetch<{ notifications: NotificationItem[] } & PaginatedMeta>(
      `/notifications${buildQuery(params ?? {})}`,
    ),
  markNotificationRead: (id: string) =>
    apiFetch<NotificationItem>(`/notifications/${id}/read`, { method: "PATCH" }),
};

// ─── Businesses & Living Profile ───
export const businessApi = {
  list: () => apiFetch<{ businesses: Business[] } & PaginatedMeta>("/businesses?limit=50"),
  create: (body: {
    name: string;
    niche: BusinessNiche;
    country: string;
    baseCurrency: SupportedCurrency;
    locale: SupportedLocale;
    stage: BusinessStage;
    bottleneck: Bottleneck;
    channelsUsed: ChannelType[];
  }) => apiFetch<Business>("/businesses", { method: "POST", body }),
  update: (businessId: string, body: Partial<Business>) =>
    apiFetch<Business>(`/businesses/${businessId}`, { method: "PATCH", body }),

  // Facts
  listFacts: (businessId: string) =>
    apiFetch<{ facts: Fact[] } & PaginatedMeta>(
      `/businesses/${businessId}/facts?limit=100`,
    ),
  upsertFacts: (
    businessId: string,
    facts: Array<{
      key: string;
      valueNumber?: string;
      valueText?: string;
      valueBool?: boolean;
      unit: Fact["unit"];
      currency?: SupportedCurrency;
      provenanceType: Fact["provenanceType"];
      sourceRef?: string;
      sourceUrl?: string;
      confidence?: number;
    }>,
  ) =>
    apiFetch<{ facts: Fact[] }>(`/businesses/${businessId}/facts`, {
      method: "POST",
      body: { facts },
    }),
  getFactHistory: (businessId: string, key: string) =>
    apiFetch<{ key?: string; versions?: Fact[]; history?: Fact[] }>(
      `/businesses/${businessId}/facts/${encodeURIComponent(key)}/history`,
    ),

  // Products
  listProducts: (businessId: string) =>
    apiFetch<{ products: Product[] } & PaginatedMeta>(
      `/businesses/${businessId}/products?limit=100`,
    ),
  createProduct: (businessId: string, body: Omit<Product, "_id">) =>
    apiFetch<Product>(`/businesses/${businessId}/products`, {
      method: "POST",
      body,
    }),
  deleteProduct: (businessId: string, id: string) =>
    apiFetch<unknown>(`/businesses/${businessId}/products/${id}`, {
      method: "DELETE",
    }),

  // Marketing Channels
  listChannels: (businessId: string) =>
    apiFetch<{ channels: MarketingChannel[] } & PaginatedMeta>(
      `/businesses/${businessId}/channels?limit=100`,
    ),
  createChannel: (businessId: string, body: Omit<MarketingChannel, "_id">) =>
    apiFetch<MarketingChannel>(`/businesses/${businessId}/channels`, {
      method: "POST",
      body,
    }),
  deleteChannel: (businessId: string, id: string) =>
    apiFetch<unknown>(`/businesses/${businessId}/channels/${id}`, {
      method: "DELETE",
    }),

  // Cost Items
  listCostItems: (businessId: string) =>
    apiFetch<{ costItems: CostItem[] } & PaginatedMeta>(
      `/businesses/${businessId}/cost-items?limit=100`,
    ),
  createCostItem: (businessId: string, body: Omit<CostItem, "_id">) =>
    apiFetch<CostItem>(`/businesses/${businessId}/cost-items`, {
      method: "POST",
      body,
    }),
  deleteCostItem: (businessId: string, id: string) =>
    apiFetch<unknown>(`/businesses/${businessId}/cost-items/${id}`, {
      method: "DELETE",
    }),
};

// ─── Conversations, Uploads & Jobs ───
export const chatApi = {
  listConversations: (businessId: string) =>
    apiFetch<{ conversations: Conversation[] } & PaginatedMeta>(
      `/businesses/${businessId}/conversations?limit=50`,
    ),
  createConversation: (
    businessId: string,
    body: { title?: string; locale?: SupportedLocale } = {},
  ) =>
    apiFetch<Conversation>(`/businesses/${businessId}/conversations`, {
      method: "POST",
      body,
    }),
  getConversation: (businessId: string, conversationId: string) =>
    apiFetch<{ conversation: Conversation; messages: ChatMessage[] }>(
      `/businesses/${businessId}/conversations/${conversationId}?limit=100`,
    ),
  sendMessage: (
    businessId: string,
    conversationId: string,
    body: { content: string; clientMessageId: string },
    signal?: AbortSignal,
  ) =>
    apiFetch<{
      userMessage: ChatMessage;
      assistantMessage: ChatMessage;
      piiDetected?: boolean;
      missingDataPrompt?: string | null;
      duplicate?: boolean;
    }>(`/businesses/${businessId}/conversations/${conversationId}/messages`, {
      method: "POST",
      body,
      signal,
    }),
  editMessage: (
    businessId: string,
    conversationId: string,
    messageId: string,
    body: { content: string },
    signal?: AbortSignal,
  ) =>
    apiFetch<{
      userMessage: ChatMessage;
      assistantMessage: ChatMessage;
      piiDetected?: boolean;
      missingDataPrompt?: string | null;
      truncatedFromSeq?: number;
    }>(
      `/businesses/${businessId}/conversations/${conversationId}/messages/${messageId}`,
      {
        method: "PATCH",
        body,
        signal,
      },
    ),
  regenerateMessage: (
    businessId: string,
    conversationId: string,
    messageId: string,
    signal?: AbortSignal,
  ) =>
    apiFetch<{
      userMessage: ChatMessage;
      assistantMessage: ChatMessage;
      piiDetected?: boolean;
      missingDataPrompt?: string | null;
      truncatedFromSeq?: number;
    }>(
      `/businesses/${businessId}/conversations/${conversationId}/messages/${messageId}/regenerate`,
      {
        method: "POST",
        signal,
      },
    ),
  deleteConversation: (businessId: string, conversationId: string) =>
    apiFetch<{ deletedConversationId: string }>(
      `/businesses/${businessId}/conversations/${conversationId}`,
      { method: "DELETE" },
    ),

  uploadSalesFile: (businessId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return apiFetch<{ upload: SalesUpload; job?: AsyncJob }>(
      `/businesses/${businessId}/uploads/sales`,
      { method: "POST", body: fd, isFormData: true },
    );
  },
  listUploads: (businessId: string) =>
    apiFetch<{ uploads: SalesUpload[] } & PaginatedMeta>(
      `/businesses/${businessId}/uploads?limit=20`,
    ),
  listJobs: (businessId: string) =>
    apiFetch<{ jobs: AsyncJob[] } & PaginatedMeta>(
      `/businesses/${businessId}/jobs?limit=20`,
    ),
};

// ─── Computations (Financial Engine & OR) ───
export const computeApi = {
  list: (businessId: string) =>
    apiFetch<{ computations: Computation[] } & PaginatedMeta>(
      `/businesses/${businessId}/computations?limit=25`,
    ),
  runEngine: (
    businessId: string,
    body: {
      model: "unit_economics_scenarios" | "cashflow_runway";
      inputs: Record<string, string>;
      useCache?: boolean;
      persistDerivedFacts?: boolean;
    },
  ) =>
    apiFetch<{ computation: Computation; cached?: boolean }>(
      `/businesses/${businessId}/computations/engine`,
      { method: "POST", body },
    ),
  runOptimize: (
    businessId: string,
    body: {
      model: OrModelId;
      overrides?: Record<string, unknown>;
      options?: {
        timeLimitMs?: number;
        returnShadowPrices?: boolean;
        relaxIfInfeasible?: boolean;
      };
      useCache?: boolean;
      persistDerivedFacts?: boolean;
    },
  ) =>
    apiFetch<{ computation: Computation; cached?: boolean }>(
      `/businesses/${businessId}/computations/optimize`,
      { method: "POST", body },
    ),
};

// ─── Action Plans, Playbooks, Reports, Tracking & Research ───
export const planApi = {
  listPlans: (businessId: string) =>
    apiFetch<{ plans: ActionPlan[] } & PaginatedMeta>(
      `/businesses/${businessId}/plans?limit=20`,
    ),
  createPlan: (
    businessId: string,
    body: {
      activate?: boolean;
      sourceComputationIds?: string[];
      conversationId?: string | null;
      steps: Array<{
        stepId: string;
        order: number;
        title: { en: string; ar: string };
        description?: { en: string; ar: string };
        playbookId?: string | null;
        playbookVersion?: number | null;
      }>;
    },
  ) =>
    apiFetch<ActionPlan>(`/businesses/${businessId}/plans`, {
      method: "POST",
      body,
    }),
  activatePlan: (businessId: string, planId: string) =>
    apiFetch<ActionPlan>(`/businesses/${businessId}/plans/${planId}/activate`, {
      method: "POST",
    }),
  updateStepStatus: (
    businessId: string,
    planId: string,
    stepId: string,
    status: PlanStepStatus,
  ) =>
    apiFetch<ActionPlan>(
      `/businesses/${businessId}/plans/${planId}/steps/${encodeURIComponent(stepId)}`,
      { method: "PATCH", body: { status } },
    ),
  listPlaybooks: () =>
    apiFetch<{ playbooks: Playbook[] } & PaginatedMeta>("/playbooks?limit=30"),
  recommendedPlaybooks: (businessId: string) =>
    apiFetch<RecommendedPlaybookItem[] | { playbooks: Playbook[] }>(
      `/businesses/${businessId}/playbooks/recommended?limit=10`,
    ),
};

export const reportsApi = {
  list: (businessId: string) =>
    apiFetch<{ reports: ReportRecord[] } & PaginatedMeta>(
      `/businesses/${businessId}/reports?limit=20`,
    ),
  create: (
    businessId: string,
    body: {
      format: "pdf" | "docx";
      locale: SupportedLocale;
      includedComputationIds: string[];
      includedPlanId?: string;
    },
  ) =>
    apiFetch<{ report: ReportRecord; file?: unknown }>(
      `/businesses/${businessId}/reports`,
      {
        method: "POST",
        body,
      },
    ),
  getDownloadUrl: (businessId: string, id: string) =>
    apiFetch<{
      reportId?: string;
      signedUrl?: string;
      url?: string;
      originalName?: string;
      fileName?: string;
    }>(`/businesses/${businessId}/reports/${id}/download`),
  share: (businessId: string, id: string, expiresInDays = 7) =>
    apiFetch<{ shareToken: string; shareUrl: string; expiresAt?: string }>(
      `/businesses/${businessId}/reports/${id}/share`,
      { method: "POST", body: { expiresInDays } },
    ),
  remove: (businessId: string, id: string) =>
    apiFetch<unknown>(`/businesses/${businessId}/reports/${id}`, {
      method: "DELETE",
    }),
  accessShared: (token: string) =>
    apiFetch<{
      format?: string;
      locale?: string;
      signedUrl?: string;
      downloadUrl?: string;
      report?: ReportRecord;
      expiresInSeconds?: number;
    }>(`/shared/reports/${encodeURIComponent(token)}`, { skipRefresh: true }),
};

export const trackingApi = {
  listCheckIns: (businessId: string) =>
    apiFetch<{ checkIns: CheckIn[] } & PaginatedMeta>(
      `/businesses/${businessId}/check-ins?limit=50`,
    ),
  createCheckIn: (
    businessId: string,
    body: {
      planId?: string;
      forDate: string;
      reportedMetrics: CheckIn["reportedMetrics"];
      notes?: string;
    },
  ) =>
    apiFetch<CheckIn>(`/businesses/${businessId}/check-ins`, {
      method: "POST",
      body,
    }),

  listDecisions: (businessId: string) =>
    apiFetch<{ decisions: DecisionLog[] } & PaginatedMeta>(
      `/businesses/${businessId}/decisions?limit=50`,
    ),
  createDecision: (
    businessId: string,
    body: { title: string; decision: string; rationale?: string; tags?: string[] },
  ) =>
    apiFetch<DecisionLog>(`/businesses/${businessId}/decisions`, {
      method: "POST",
      body,
    }),
  deleteDecision: (businessId: string, id: string) =>
    apiFetch<unknown>(`/businesses/${businessId}/decisions/${id}`, {
      method: "DELETE",
    }),

  listResearch: (businessId: string) =>
    apiFetch<{
      signals?: MarketResearchEntry[];
      research?: MarketResearchEntry[];
      entries?: MarketResearchEntry[];
    }>(`/businesses/${businessId}/research?limit=30`),
  createResearch: (
    businessId: string,
    body: {
      source: "manual" | "google_places";
      query: string;
      geo?: string;
      competitors?: MarketResearchEntry["competitors"];
    },
  ) =>
    apiFetch<MarketResearchEntry>(`/businesses/${businessId}/research`, {
      method: "POST",
      body,
    }),
};
