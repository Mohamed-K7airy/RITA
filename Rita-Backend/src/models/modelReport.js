import mongoose from "mongoose";
import { LOCALES } from "../config/taxonomy.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const trustSummarySchema = new mongoose.Schema(
  {
    verified: { type: Number, default: 0, min: 0 },
    unverified: { type: Number, default: 0, min: 0 },
  },
  { _id: false },
);

const reviewSchema = new mongoose.Schema(
  {
    required: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected", null],
      default: null,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewedAt: { type: Date, default: null },
    notes: { type: String, trim: true, maxlength: 1000, default: "" },
  },
  { _id: false },
);

const shareLinkSchema = new mongoose.Schema(
  {
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { _id: true },
);

const errorSchema = new mongoose.Schema(
  {
    code: { type: String, trim: true },
    message: { type: String, trim: true },
  },
  { _id: false },
);

const reportSchema = new mongoose.Schema({
  businessId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Business",
    required: true,
    immutable: true,
  },
  requestedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  format: {
    type: String,
    enum: ["pdf", "docx"],
    required: true,
  },
  locale: {
    type: String,
    enum: LOCALES,
    default: "en",
    required: true,
  },
  status: {
    type: String,
    enum: ["queued", "generating", "ready", "failed", "expired"],
    default: "queued",
    required: true,
  },
  includedComputationIds: {
    type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Computation" }],
    required: true,
    validate: {
      validator: (arr) => Array.isArray(arr) && arr.length > 0,
      message: "At least one verified computation must be included in report",
    },
  },
  includedPlanId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "ActionPlan",
    default: null,
  },
  payloadHash: {
    type: String,
    required: true,
    trim: true,
  },
  trustSummary: {
    type: trustSummarySchema,
    required: true,
  },
  fileId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "File",
    default: null,
  },
  jobId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Job",
    default: null,
  },
  review: {
    type: reviewSchema,
    default: () => ({ required: false, status: null }),
  },
  shareLinks: {
    type: [shareLinkSchema],
    default: [],
  },
  downloadCount: {
    type: Number,
    default: 0,
    min: 0,
    required: true,
  },
  error: {
    type: errorSchema,
    default: null,
  },
  isDeleted: {
    type: Boolean,
    default: false,
    required: true,
  },
  deletedAt: {
    type: Date,
    default: null,
  },
});

reportSchema.plugin(decimalTransformPlugin);
reportSchema.plugin(tenantScopePlugin);

reportSchema.index({
  organizationId: 1,
  businessId: 1,
  isDeleted: 1,
  createdAt: -1,
});
reportSchema.index({ organizationId: 1, status: 1 });
reportSchema.index({ "shareLinks.tokenHash": 1 }, { sparse: true });

const Report = mongoose.model("Report", reportSchema);
export default Report;
