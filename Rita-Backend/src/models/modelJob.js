import mongoose from "mongoose";
import env from "../config/env.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

// R-10 & Q10: async background jobs only
export const JOB_TYPES = Object.freeze([
  "dataset_analysis",
  "report_render",
  "market_research",
  "data_export",
  "data_deletion",
]);

export const JOB_STATUSES = Object.freeze([
  "queued",
  "running",
  "succeeded",
  "failed",
  "timed_out",
  "cancelled",
]);

const refSchema = new mongoose.Schema(
  {
    kind: { type: String, trim: true },
    id: { type: String, trim: true },
  },
  { _id: false },
);

const errorSchema = new mongoose.Schema(
  {
    code: { type: String, trim: true },
    message: { type: String, trim: true },
    retryable: { type: Boolean, default: false },
  },
  { _id: false },
);

const jobSchema = new mongoose.Schema({
  businessId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Business",
    default: null,
  },
  requestedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  type: {
    type: String,
    enum: JOB_TYPES,
    required: true,
  },
  status: {
    type: String,
    enum: JOB_STATUSES,
    default: "queued",
    required: true,
  },
  idempotencyKey: {
    type: String,
    trim: true,
    maxlength: 128,
    default: undefined,
  },
  bullJobId: {
    type: String,
    trim: true,
    default: null,
  },
  inputRef: {
    type: refSchema,
    default: null,
  },
  resultRef: {
    type: refSchema,
    default: null,
  },
  progress: {
    type: Number,
    default: 0,
    min: 0,
    max: 100,
  },
  attempts: {
    type: Number,
    default: 0,
    min: 0,
  },
  maxAttempts: {
    type: Number,
    default: 3,
    min: 1,
    max: 10,
  },
  timeoutMs: {
    type: Number,
    default: 120000,
    min: 1000,
  },
  error: {
    type: errorSchema,
    default: null,
  },
  startedAt: {
    type: Date,
    default: null,
  },
  finishedAt: {
    type: Date,
    default: null,
  },
  expiresAt: {
    type: Date,
    required: true,
    default: () => new Date(Date.now() + env.RETENTION_JOB_DAYS * MS_PER_DAY),
  },
});

jobSchema.plugin(decimalTransformPlugin);
jobSchema.plugin(tenantScopePlugin);

jobSchema.index(
  { organizationId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
    name: "unique_job_idempotency_key_per_org",
  },
);
jobSchema.index({ organizationId: 1, status: 1, createdAt: -1 });
jobSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const Job = mongoose.model("Job", jobSchema);
export default Job;
