export const CURRENCIES = Object.freeze(["USD", "EGP", "SAR", "AED"]);
export const LOCALES = Object.freeze(["en", "ar"]);

export const USER_STATUSES = Object.freeze([
  "pending_activation",
  "active",
  "deactivated",
]);

export const ORG_STATUSES = Object.freeze(["active", "suspended", "deleted"]);

export const MEMBERSHIP_STATUSES = Object.freeze(["active", "suspended"]);

export const INVITATION_STATUSES = Object.freeze([
  "pending",
  "accepted",
  "revoked",
  "expired",
]);

export const PROVENANCE_TYPES = Object.freeze([
  "user_data",
  "sourced",
  "computed",
  "optimized",
  "estimated",
]);

export const BUSINESS_NICHES = Object.freeze([
  "ecommerce",
  "retail",
  "pharmacy",
  "clinic",
  "restaurant",
  "saas",
  "services",
  "other",
]);

export const BUSINESS_STAGES = Object.freeze([
  "idea",
  "first_customers",
  "growth",
  "scaling",
]);

export const BOTTLENECKS = Object.freeze([
  "high_return_rate",
  "low_net_margin",
  "high_cac",
  "cashflow_crunch",
  "inventory_stockout",
  "slow_inventory_turnover",
  "low_conversion_rate",
  "sales_capacity_limit",
  "other",
]);

export const DATA_REQUEST_TYPES = Object.freeze(["export", "deletion"]);

export const DATA_REQUEST_STATUSES = Object.freeze([
  "requested",
  "awaiting_confirmation",
  "confirmed",
  "queued",
  "processing",
  "completed",
  "failed",
  "rejected",
  "cancelled",
  "expired",
]);

export const FACT_UNITS = Object.freeze([
  "currency",
  "ratio",
  "percent",
  "count",
  "days",
  "text",
  "bool",
]);

export const CHANNEL_TYPES = Object.freeze([
  "acquisition",
  "retargeting",
  "search",
  "whatsapp_reactivation",
  "other",
]);

export const COST_CATEGORIES = Object.freeze([
  "fixed",
  "variable",
  "advertising",
  "logistics",
  "payroll",
  "other",
]);

export const COST_PERIODS = Object.freeze(["weekly", "monthly", "one_time"]);

export const PLAYBOOK_EVIDENCE_STATUSES = Object.freeze([
  "field_tested",
  "expert_reviewed",
  "experimental",
]);

export const DEFAULT_PLAN_LIMITS = Object.freeze({
  maxBusinesses: 1,
  maxMembers: 5,
  reportsPerMonth: 30,
  aiMessagesPerMonth: 500,
});
