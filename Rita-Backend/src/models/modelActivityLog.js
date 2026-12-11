import mongoose from "mongoose";
import env from "../config/env.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const resourceSchema = new mongoose.Schema(
  {
    kind: { type: String, trim: true, maxlength: 80 },
    id: { type: String, trim: true, maxlength: 120 },
  },
  { _id: false },
);

const changesSchema = new mongoose.Schema(
  {
    before: { type: mongoose.Schema.Types.Mixed },
    after: { type: mongoose.Schema.Types.Mixed },
  },
  { _id: false },
);

const activityLogSchema = new mongoose.Schema({
  actorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  actorType: {
    type: String,
    enum: ["user", "system", "admin", "or_service"],
    default: "user",
    required: true,
  },
  action: {
    type: String,
    required: true,
    trim: true,
    maxlength: 120,
  },
  resource: {
    type: resourceSchema,
    default: null,
  },
  changes: {
    type: changesSchema,
    default: null,
  },
  outcome: {
    type: String,
    enum: ["success", "denied", "failed"],
    default: "success",
    required: true,
  },
  ip: {
    type: String,
    maxlength: 100,
    default: "",
  },
  userAgent: {
    type: String,
    maxlength: 500,
    default: "",
  },
  requestId: {
    type: String,
    maxlength: 120,
    default: "",
  },
  reason: {
    type: String,
    maxlength: 500,
    default: null,
  },
  // Initial proposal: 12 months (365 days), configurable via env, subject to legal review (Q10)
  expiresAt: {
    type: Date,
    required: true,
    default: () => new Date(Date.now() + env.RETENTION_AUDIT_DAYS * MS_PER_DAY),
  },
});

activityLogSchema.plugin(decimalTransformPlugin);
activityLogSchema.plugin(tenantScopePlugin, { allowGlobalScope: true });

// Append-only enforcement: block mutations/deletions through Mongoose
const IMMUTABLE_HOOKS = [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "findOneAndReplace",
  "deleteOne",
  "deleteMany",
  "findOneAndDelete",
];

for (const hook of IMMUTABLE_HOOKS) {
  activityLogSchema.pre(hook, function blockMutation() {
    throw new Error(
      `ActivityLog is append-only: ${hook}() is not permitted`,
    );
  });
}

activityLogSchema.index({ organizationId: 1, createdAt: -1 });
activityLogSchema.index({ organizationId: 1, action: 1, createdAt: -1 });
activityLogSchema.index({
  organizationId: 1,
  "resource.kind": 1,
  "resource.id": 1,
});
activityLogSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const ActivityLog = mongoose.model("ActivityLog", activityLogSchema);
export default ActivityLog;
