import mongoose from "mongoose";
import {
  DATA_REQUEST_STATUSES,
  DATA_REQUEST_TYPES,
} from "../config/taxonomy.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const confirmationSchema = new mongoose.Schema(
  {
    tokenHash: { type: String, select: false },
    confirmedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    confirmedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
  },
  { _id: false },
);

const retentionCheckSchema = new mongoose.Schema(
  {
    checkedAt: { type: Date, default: null },
    passed: { type: Boolean, default: false },
    blockedReason: { type: String, trim: true, default: null },
    obligations: { type: [String], default: [] },
  },
  { _id: false },
);

const statusHistoryEntrySchema = new mongoose.Schema(
  {
    from: { type: String, default: null },
    to: { type: String, required: true },
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reason: { type: String, trim: true, maxlength: 500, default: "" },
    at: { type: Date, default: Date.now, required: true },
  },
  { _id: false },
);

const errorSchema = new mongoose.Schema(
  {
    code: { type: String, trim: true },
    message: { type: String, trim: true },
    retryable: { type: Boolean, default: false },
    failedAt: { type: Date, default: null },
  },
  { _id: false },
);

// Q10 / R-17: Strictly organization-scoped data export & safe deletion workflow
const dataRequestSchema = new mongoose.Schema({
  requestedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  type: {
    type: String,
    enum: DATA_REQUEST_TYPES,
    required: true,
    immutable: true,
  },
  scope: {
    type: String,
    enum: ["organization", "business", "user_data"],
    required: true,
    immutable: true,
  },
  targetBusinessId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Business",
    default: null,
  },
  status: {
    type: String,
    enum: DATA_REQUEST_STATUSES,
    default: "requested",
    required: true,
  },
  confirmation: {
    type: confirmationSchema,
    default: null,
  },
  retentionCheck: {
    type: retentionCheckSchema,
    default: null,
  },
  jobId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Job",
    default: null,
  },
  exportFileId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "File",
    default: null,
  },
  downloadExpiresAt: {
    type: Date,
    default: null,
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
    max: 5,
  },
  summary: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  error: {
    type: errorSchema,
    default: null,
  },
  statusHistory: {
    type: [statusHistoryEntrySchema],
    default: [],
  },
});

dataRequestSchema.plugin(decimalTransformPlugin);
dataRequestSchema.plugin(tenantScopePlugin);

dataRequestSchema.index({ organizationId: 1, createdAt: -1 });
dataRequestSchema.index({ organizationId: 1, type: 1, status: 1 });
dataRequestSchema.index({ status: 1, downloadExpiresAt: 1 });

const DataRequest = mongoose.model("DataRequest", dataRequestSchema);
export default DataRequest;
