export const PERMISSIONS = Object.freeze({
  // Organization
  ORG_READ: "org.read",
  ORG_UPDATE: "org.update",
  ORG_DELETE: "org.delete",
  OWNERSHIP_TRANSFER: "ownership.transfer",

  // Billing & Audit
  BILLING_READ: "billing.read",
  BILLING_MANAGE: "billing.manage",
  AUDIT_READ: "audit.read",

  // Data Governance (Q10)
  DATA_REQUEST_CREATE: "data_request.create",
  DATA_REQUEST_READ: "data_request.read",
  DATA_REQUEST_CONFIRM: "data_request.confirm",

  // Members & Invitations
  MEMBERS_READ: "members.read",
  MEMBERS_INVITE: "members.invite",
  MEMBERS_CHANGE_ROLE: "members.change_role",
  MEMBERS_REMOVE: "members.remove",

  // Businesses
  BUSINESS_READ: "business.read",
  BUSINESS_CREATE: "business.create",
  BUSINESS_UPDATE: "business.update",
  BUSINESS_DELETE: "business.delete",

  // Business Profile & Catalog
  PROFILE_READ: "profile.read",
  PROFILE_WRITE: "profile.write",
  PROFILE_DELETE: "profile.delete",

  // Uploads & Datasets
  UPLOAD_READ: "upload.read",
  UPLOAD_CREATE: "upload.create",
  UPLOAD_ANALYZE: "upload.analyze",
  UPLOAD_DELETE: "upload.delete",

  // AI Conversations
  CONVERSATION_READ: "conversation.read",
  CONVERSATION_CREATE: "conversation.create",
  CONVERSATION_SEND: "conversation.send",
  CONVERSATION_DELETE: "conversation.delete",

  // Compute, Optimization & Research
  COMPUTE_READ: "compute.read",
  COMPUTE_RUN: "compute.run",
  OPTIMIZE_RUN: "optimize.run",
  RESEARCH_READ: "research.read",
  RESEARCH_REFRESH: "research.refresh",

  // Plans, Check-ins, Decisions
  PLAN_READ: "plan.read",
  PLAN_UPDATE: "plan.update",
  CHECKIN_READ: "checkin.read",
  CHECKIN_CREATE: "checkin.create",
  DECISION_READ: "decision.read",
  DECISION_CREATE: "decision.create",
  DECISION_DELETE: "decision.delete",

  // Reports
  REPORT_READ: "report.read",
  REPORT_DOWNLOAD: "report.download",
  REPORT_EXPORT: "report.export",
  REPORT_SHARE: "report.share",
  REPORT_DELETE: "report.delete",

  // Notifications (self)
  NOTIFICATIONS_READ: "notifications.read",
  NOTIFICATIONS_UPDATE: "notifications.update",
});

const P = PERMISSIONS;

const VIEWER_PERMS = [
  P.ORG_READ,
  P.MEMBERS_READ,
  P.BUSINESS_READ,
  P.PROFILE_READ,
  P.UPLOAD_READ,
  P.CONVERSATION_READ,
  P.COMPUTE_READ,
  P.RESEARCH_READ,
  P.PLAN_READ,
  P.CHECKIN_READ,
  P.DECISION_READ,
  P.REPORT_READ,
  P.REPORT_DOWNLOAD,
  P.NOTIFICATIONS_READ,
  P.NOTIFICATIONS_UPDATE,
];

const ANALYST_PERMS = [
  ...VIEWER_PERMS,
  P.PROFILE_WRITE,
  P.PROFILE_DELETE,
  P.UPLOAD_CREATE,
  P.UPLOAD_ANALYZE,
  P.UPLOAD_DELETE, // own enforced in service
  P.CONVERSATION_CREATE,
  P.CONVERSATION_SEND,
  P.CONVERSATION_DELETE, // own enforced in service
  P.COMPUTE_RUN,
  P.OPTIMIZE_RUN,
  P.RESEARCH_REFRESH,
  P.PLAN_UPDATE,
  P.CHECKIN_CREATE,
  P.DECISION_CREATE,
  P.REPORT_EXPORT,
  P.REPORT_DELETE, // own enforced in service
];

const ADMIN_PERMS = [
  ...ANALYST_PERMS,
  P.ORG_UPDATE,
  P.BILLING_READ,
  P.AUDIT_READ,
  P.DATA_REQUEST_READ,
  P.DATA_REQUEST_CREATE,
  P.MEMBERS_INVITE,
  P.MEMBERS_CHANGE_ROLE,
  P.MEMBERS_REMOVE,
  P.BUSINESS_CREATE,
  P.BUSINESS_UPDATE,
  P.DECISION_DELETE,
  P.REPORT_SHARE,
];

const OWNER_PERMS = [
  ...ADMIN_PERMS,
  P.ORG_DELETE,
  P.OWNERSHIP_TRANSFER,
  P.BILLING_MANAGE,
  P.BUSINESS_DELETE,
  P.DATA_REQUEST_CONFIRM,
];

export const ROLE_PERMISSIONS = Object.freeze({
  owner: new Set(OWNER_PERMS),
  admin: new Set(ADMIN_PERMS),
  analyst: new Set(ANALYST_PERMS),
  viewer: new Set(VIEWER_PERMS),
});

export default PERMISSIONS;
