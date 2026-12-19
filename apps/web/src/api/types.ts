/**
 * Canonical TypeScript contracts aligned 1:1 with Rita-Backend (API_ENDPOINTS.md & taxonomy.js)
 * and core/contracts/events.py.
 */

export type SupportedLocale = "en" | "ar";
export type SupportedCurrency = "EGP" | "USD" | "SAR" | "AED";

export type ProvenanceType =
  | "user_data"
  | "sourced"
  | "computed"
  | "optimized"
  | "estimated";

export type BusinessNiche =
  | "ecommerce"
  | "retail"
  | "pharmacy"
  | "clinic"
  | "restaurant"
  | "saas"
  | "services"
  | "other";

export type BusinessStage = "idea" | "first_customers" | "growth" | "scaling";

export type Bottleneck =
  | "high_return_rate"
  | "low_net_margin"
  | "high_cac"
  | "cashflow_crunch"
  | "inventory_stockout"
  | "slow_inventory_turnover"
  | "low_conversion_rate"
  | "sales_capacity_limit"
  | "other";

export type FactUnit =
  | "currency"
  | "ratio"
  | "percent"
  | "count"
  | "days"
  | "text"
  | "bool";

export type ChannelType =
  | "acquisition"
  | "retargeting"
  | "search"
  | "whatsapp_reactivation"
  | "other";

export type CostCategory =
  | "fixed"
  | "variable"
  | "advertising"
  | "logistics"
  | "payroll"
  | "other";

export type CostPeriod = "weekly" | "monthly" | "one_time";

export type OrModelId =
  | "budget_allocation"
  | "pricing_product_mix"
  | "inventory_cashflow"
  | "sales_capacity";

export type OrgRole = "owner" | "admin" | "analyst" | "viewer";

export interface BilingualText {
  en: string;
  ar: string;
}

export interface ApiFieldError {
  path: string;
  message: string;
}

export interface PaginatedMeta {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

export interface User {
  _id: string;
  email: string;
  fullName: string;
  phone?: string;
  preferredLocale: SupportedLocale;
  status?: string;
  platformRole?: string | null;
  createdAt?: string;
}

export interface PlanLimits {
  maxBusinesses: number;
  maxMembers: number;
  reportsPerMonth: number;
  aiMessagesPerMonth: number;
}

export interface Organization {
  _id: string;
  name: string;
  slug?: string;
  countryCode?: string;
  defaultCurrency: SupportedCurrency;
  defaultLocale: SupportedLocale;
  timezone: string;
  weekStartsOn: number;
  status?: string;
  planCode?: string;
  planLimits?: PlanLimits;
}

export interface OrgMembershipSummary {
  organizationId: string;
  organization?: Organization;
  name?: string;
  role: OrgRole;
  status: "active" | "suspended";
}

export interface AuthSessionData {
  user?: User;
  organization?: Organization | null;
  activeOrganization?: Organization | null;
  role: OrgRole | null;
  permissions: string[];
  organizations?: OrgMembershipSummary[];
}

export interface Business {
  _id: string;
  organizationId?: string;
  name: string;
  niche: BusinessNiche;
  country: string;
  baseCurrency: SupportedCurrency;
  locale: SupportedLocale;
  stage: BusinessStage;
  bottleneck: Bottleneck;
  channelsUsed: ChannelType[];
  profileVersion?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface Fact {
  _id: string;
  key: string;
  valueNumber?: string | number | null;
  valueText?: string | null;
  valueBool?: boolean | null;
  unit: FactUnit;
  currency?: SupportedCurrency | null;
  provenanceType: ProvenanceType;
  sourceRef?: string;
  sourceUrl?: string;
  confidence: number;
  version: number;
  isCurrent?: boolean;
  asOf?: string;
  updatedAt?: string;
  createdAt?: string;
}

export interface Product {
  _id: string;
  sku: string;
  name: BilingualText;
  category?: string;
  price: string;
  unitCost: string;
  currency: SupportedCurrency;
  expectedReturnRate?: string;
  active?: boolean;
  inventory?: {
    onHand?: number;
    reorderPoint?: number;
    supplierMoq?: number;
    leadTimeDays?: number;
  };
  supplier?: {
    name?: string;
    paymentTermsDays?: number;
  };
}

export interface ResponseCurveSegment {
  upTo: string;
  marginalReturn: string;
}

export interface MarketingChannel {
  _id: string;
  key: string;
  label: BilingualText;
  type: ChannelType;
  currentSpend: string;
  minSpend: string;
  maxSpend: string;
  active?: boolean;
  responseCurve?: {
    model: string;
    fittedFrom: ProvenanceType;
    version: number;
    segments: ResponseCurveSegment[];
  };
}

export interface CostItem {
  _id: string;
  name: string;
  category: CostCategory;
  amount: string;
  currency: SupportedCurrency;
  period: CostPeriod;
  channelId?: string | null;
  provenanceType: ProvenanceType;
  effectiveFrom?: string;
}

export interface Computation {
  _id: string;
  kind: "engine" | "optimization" | "optimize";
  model: string;
  status: "completed" | "failed" | string;
  solverStatus?: "OPTIMAL" | "FEASIBLE" | "RELAXED" | "INFEASIBLE" | string | null;
  inputs?: Record<string, unknown>;
  inputSnapshot?: Record<string, unknown>;
  output?: Record<string, unknown> | null;
  outputs?: Record<string, unknown> | null;
  objective?: {
    current?: string | null;
    optimal?: string | null;
    upliftPct?: string | null;
  } | null;
  bindingConstraints?: Array<{ name: string; shadowPrice: string }>;
  relaxation?: Record<string, unknown> | null;
  derivedFacts?: Array<Record<string, unknown>>;
  solveTimeMs?: number | null;
  latencyMs?: number;
  createdAt?: string;
}

export interface Conversation {
  _id: string;
  businessId: string;
  userId?: string;
  title: string;
  locale: SupportedLocale;
  status: "active" | "archived";
  processingState?: "idle" | "processing" | "failed";
  messageCount?: number;
  lastMessageAt?: string;
  createdAt?: string;
}

export interface MessageTrust {
  state?: "verified" | "repaired" | "redacted" | "failed" | string;
  verifiedNumbers?: number;
  unverifiedNumbers?: number;
  repairAttempts?: number;
  passed?: boolean;
}

export interface ChatMessage {
  _id: string;
  conversationId: string;
  seq?: number;
  role: "user" | "assistant";
  content: string;
  status: "streaming" | "completed" | "failed" | "aborted";
  clientMessageId?: string;
  trust?: MessageTrust;
  usage?: {
    model?: string;
    inputTokens?: number;
    outputTokens?: number;
    costUsd?: string;
    latencyMs?: number;
  };
  error?: { code?: string; message?: string };
  piiDetected?: boolean;
  missingDataPrompt?: string | null;
  createdAt?: string;
}

export interface SalesUpload {
  _id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  purpose?: string;
  status: string;
  analysis?: Record<string, unknown> | null;
  createdAt?: string;
}

export interface AsyncJob {
  _id: string;
  type: string;
  status: "queued" | "processing" | "completed" | "failed";
  progress?: number;
  error?: string;
  createdAt?: string;
}

export type PlanStepStatus = "todo" | "in_progress" | "done" | "skipped";

export interface ActionPlanStep {
  stepId: string;
  order: number;
  title: BilingualText | string;
  description?: BilingualText | string;
  expectedImpact?: BilingualText | string;
  status: PlanStepStatus;
  playbookId?: string;
  ownerNote?: string;
  dueDate?: string;
}

export interface ActionPlan {
  _id: string;
  title?: string;
  status: "draft" | "active" | "superseded" | "completed";
  steps: ActionPlanStep[];
  createdAt?: string;
  updatedAt?: string;
}

export interface PlaybookLocaleContent {
  title?: string;
  why?: string;
  steps?: string[];
}

export interface Playbook {
  _id?: string;
  playbookId: string;
  version?: number;
  niche?: string | string[];
  evidenceStatus?: "field_tested" | "expert_reviewed" | "experimental";
  title?: BilingualText | string;
  summary?: BilingualText | string;
  locales?: {
    en?: PlaybookLocaleContent;
    ar?: PlaybookLocaleContent;
  };
  steps?: Array<BilingualText | string>;
  score?: number;
  missingFacts?: string[];
  matchedCriteria?: string[];
}

export interface RecommendedPlaybookItem {
  playbook: Playbook;
  score: number;
  matchedCriteria?: string[];
  missingFacts?: string[];
}

export interface CheckInMetric {
  factKey: string;
  actual: string;
  expected?: string;
  unit: string;
}

export interface CheckIn {
  _id: string;
  planId?: string;
  forDate: string;
  reportedMetrics: CheckInMetric[];
  stepUpdates?: Array<{ stepId: string; status: PlanStepStatus }>;
  notes?: string;
  createdAt?: string;
}

export interface DecisionLog {
  _id: string;
  title: string;
  decision: string;
  rationale?: string;
  tags?: string[];
  decidedAt?: string;
  createdAt?: string;
}

export interface ReportRecord {
  _id: string;
  format: "pdf" | "docx";
  locale: SupportedLocale;
  status: string;
  fileName?: string;
  shareUrl?: string;
  createdAt?: string;
}

export interface MarketResearchEntry {
  _id: string;
  source: "manual" | "google_places";
  query: string;
  geo?: string;
  competitors?: Array<{
    name: string;
    rating?: number;
    reviewCount?: number;
    priceLevel?: number;
    notes?: string;
  }>;
  createdAt?: string;
}

export interface NotificationItem {
  _id: string;
  type: string;
  titleKey?: string;
  title?: string;
  body?: string;
  readAt?: string | null;
  createdAt?: string;
}

export interface MemberRecord {
  _id: string;
  userId: string | User;
  role: OrgRole;
  status: "active" | "suspended";
  createdAt?: string;
}

export interface InvitationRecord {
  _id: string;
  email: string;
  role: Exclude<OrgRole, "owner">;
  status: "pending" | "accepted" | "revoked" | "expired";
  inviteToken?: string;
  inviteUrl?: string;
  expiresAt?: string;
  createdAt?: string;
}

export interface BillingPlan {
  planCode: string;
  amount: string;
  currency: SupportedCurrency;
  interval: "one_time" | "monthly";
  durationDays: number;
  entitlements: PlanLimits;
}

export interface BillingSummary {
  defaultProvider: string;
  providers: string[];
  plans: BillingPlan[];
  subscriptions: Array<{
    _id: string;
    planCode: string;
    status: string;
    provider: string;
    currentPeriodStart?: string;
    currentPeriodEnd?: string;
  }>;
  payments: Array<{
    _id: string;
    planCode: string;
    amount: string;
    currency: SupportedCurrency;
    status: string;
    provider: string;
    reference?: string;
    paidAt?: string;
    createdAt?: string;
  }>;
}

export interface DataRequestRecord {
  _id: string;
  type: "export" | "deletion";
  scope: "organization" | "business" | "user_data";
  status: string;
  confirmationToken?: string;
  createdAt?: string;
}

export interface ActivityLogRecord {
  _id: string;
  action: string;
  outcome?: string;
  resource?: { kind?: string; id?: string };
  actorId?: string | User;
  createdAt?: string;
}
