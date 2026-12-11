import ActivityLog from "../models/modelActivityLog.js";
import logger from "./logger.js";

export const ACTIONS = Object.freeze({
  AUTH_REGISTER: "auth.register",
  AUTH_LOGIN: "auth.login",
  AUTH_LOGIN_FAILED: "auth.login_failed",
  AUTH_LOGOUT: "auth.logout",
  AUTH_REFRESH: "auth.refresh",
  AUTH_REFRESH_REUSE: "auth.refresh_reuse",
  AUTH_SWITCH_ORG: "auth.switch_org",
  AUTH_PASSWORD_CHANGE: "auth.password_change",

  USER_PROFILE_UPDATE: "user.profile_update",

  ORG_CREATE: "org.create",
  ORG_UPDATE: "org.update",
  ORG_OWNERSHIP_TRANSFER: "org.ownership_transfer",

  MEMBER_ROLE_CHANGE: "member.role_change",
  MEMBER_STATUS_CHANGE: "member.status_change",
  MEMBER_REMOVE: "member.remove",

  INVITATION_CREATE: "invitation.create",
  INVITATION_ACCEPT: "invitation.accept",
  INVITATION_REVOKE: "invitation.revoke",

  BUSINESS_CREATE: "business.create",
  BUSINESS_UPDATE: "business.update",
  BUSINESS_DELETE: "business.delete",

  FACT_UPSERT: "fact.upsert",

  PRODUCT_CREATE: "product.create",
  PRODUCT_UPDATE: "product.update",
  PRODUCT_DELETE: "product.delete",

  CHANNEL_CREATE: "channel.create",
  CHANNEL_UPDATE: "channel.update",
  CHANNEL_DELETE: "channel.delete",

  COST_ITEM_CREATE: "cost_item.create",
  COST_ITEM_UPDATE: "cost_item.update",
  COST_ITEM_DELETE: "cost_item.delete",

  COMPUTE_ENGINE_RUN: "compute.engine_run",
  COMPUTE_OPTIMIZE_RUN: "compute.optimize_run",

  CONVERSATION_CREATE: "conversation.create",
  CONVERSATION_DELETE: "conversation.delete",
  CONVERSATION_MESSAGE_SEND: "conversation.message_send",

  UPLOAD_CREATE: "upload.create",
  UPLOAD_DELETE: "upload.delete",
  DATASET_ANALYZE: "dataset.analyze",

  PLAN_CREATE: "plan.create",
  PLAN_ACTIVATE: "plan.activate",
  PLAN_STEP_UPDATE: "plan.step_update",

  CHECKIN_CREATE: "checkin.create",

  DECISION_CREATE: "decision.create",
  DECISION_DELETE: "decision.delete",

  REPORT_EXPORT: "report.export",
  REPORT_SHARE: "report.share",
  REPORT_DELETE: "report.delete",

  REVIEW_ASSIGN: "review.assign",
  REVIEW_RESOLVE: "review.resolve",

  RESEARCH_CREATE: "research.create",
  BILLING_CHECKOUT: "billing.checkout",
  BILLING_PAYMENT_RECORDED: "billing.payment_recorded",
  BILLING_PAYMENT_REFUNDED: "billing.payment_refunded",
  BILLING_SUBSCRIPTION_CANCEL: "billing.subscription_cancel",

  DATA_REQUEST_CREATE: "data_request.create",
  DATA_REQUEST_CONFIRM: "data_request.confirm",
  DATA_REQUEST_COMPLETE: "data_request.complete",
  DATA_REQUEST_REJECT: "data_request.reject",
  DATA_REQUEST_CANCEL: "data_request.cancel",

  ADMIN_ORG_STATUS: "admin.org_status",
  ADMIN_BREAK_GLASS: "admin.break_glass",
});

const SENSITIVE_KEYS = new Set([
  "password",
  "passwordHash",
  "currentPassword",
  "newPassword",
  "refreshToken",
  "refreshTokenHash",
  "accessToken",
  "token",
  "tokenHash",
  "secret",
]);

const redactObject = (value, depth = 0) => {
  if (depth > 5 || value === null || value === undefined) return value;
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.map((v) => redactObject(v, depth + 1));
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SENSITIVE_KEYS.has(k) ? "[REDACTED]" : redactObject(v, depth + 1);
    }
    return out;
  }
  return value;
};

export const logActivity = async ({
  req = null,
  organizationId = null,
  actorId = null,
  actorType = "user",
  action,
  resource = null,
  changes = null,
  outcome = "success",
  reason = null,
}) => {
  try {
    const resolvedOrgId =
      organizationId ?? req?.tenant?.organizationId ?? null;
    const resolvedActorId = actorId ?? req?.currentUser?.id ?? null;

    await ActivityLog.create({
      organizationId: resolvedOrgId,
      actorId: resolvedActorId,
      actorType,
      action,
      resource: resource
        ? {
            kind: resource.kind,
            id: resource.id !== undefined ? String(resource.id) : undefined,
          }
        : null,
      changes: changes ? redactObject(changes) : null,
      outcome,
      ip: req?.ip || "",
      userAgent: req?.get?.("user-agent") || "",
      requestId: req?.requestId || "",
      reason,
    });
  } catch (err) {
    // Do not hide the primary business operation result if audit logging fails
    logger.error({ err, action }, "Failed to write activity log");
  }
};

export default logActivity;
