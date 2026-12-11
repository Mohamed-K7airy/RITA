import mongoose from "mongoose";
import env from "../config/env.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const NOTIFICATION_TYPES = Object.freeze([
  "job_completed",
  "job_failed",
  "report_ready",
  "check_in_due",
  "plan_updated",
  "billing",
  "break_glass",
  "system",
]);

const linkSchema = new mongoose.Schema(
  {
    kind: { type: String, trim: true },
    id: { type: String, trim: true },
  },
  { _id: false },
);

const notificationSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  // R-15: organizationId required unless scope === 'global'
  scope: {
    type: String,
    enum: ["org", "global"],
    default: "org",
    required: true,
  },
  type: {
    type: String,
    enum: NOTIFICATION_TYPES,
    required: true,
  },
  titleKey: {
    type: String,
    required: true,
    trim: true,
    maxlength: 120,
  },
  bodyKey: {
    type: String,
    required: true,
    trim: true,
    maxlength: 160,
  },
  params: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
  link: {
    type: linkSchema,
    default: null,
  },
  readAt: {
    type: Date,
    default: null,
  },
  expiresAt: {
    type: Date,
    required: true,
    default: () =>
      new Date(Date.now() + env.RETENTION_NOTIFICATION_DAYS * MS_PER_DAY),
  },
});

notificationSchema.pre("validate", function enforceOrgScope() {
  if (this.scope === "org" && !this.organizationId) {
    this.invalidate(
      "organizationId",
      "organizationId is required when notification scope is 'org'",
    );
  }
});

notificationSchema.plugin(decimalTransformPlugin);
notificationSchema.plugin(tenantScopePlugin, { allowGlobalScope: true });

notificationSchema.index({
  userId: 1,
  organizationId: 1,
  readAt: 1,
  createdAt: -1,
});
notificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const Notification = mongoose.model("Notification", notificationSchema);
export default Notification;
