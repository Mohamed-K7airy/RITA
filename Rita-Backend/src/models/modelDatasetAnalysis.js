import mongoose from "mongoose";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const periodSchema = new mongoose.Schema(
  {
    from: { type: Date, default: null },
    to: { type: Date, default: null },
  },
  { _id: false },
);

const qualityReportSchema = new mongoose.Schema(
  {
    rowsRead: { type: Number, default: 0, min: 0 },
    rowsRejected: { type: Number, default: 0, min: 0 },
    warnings: { type: [String], default: [] },
  },
  { _id: false },
);

const errorSchema = new mongoose.Schema(
  {
    code: { type: String, trim: true },
    message: { type: String, trim: true },
  },
  { _id: false },
);

// Stores ONLY aggregated KPIs — zero raw sales rows and zero customer PII (Principle 7)
const datasetAnalysisSchema = new mongoose.Schema({
  businessId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Business",
    required: true,
    immutable: true,
  },
  fileId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "File",
    required: true,
    immutable: true,
  },
  jobId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Job",
    required: true,
  },
  status: {
    type: String,
    enum: ["queued", "processing", "completed", "failed"],
    default: "queued",
    required: true,
  },
  period: {
    type: periodSchema,
    default: null,
  },
  aggregates: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  qualityReport: {
    type: qualityReportSchema,
    default: null,
  },
  piiDetected: {
    type: Boolean,
    default: false,
    required: true,
  },
  derivedFactIds: {
    type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Fact" }],
    default: [],
  },
  error: {
    type: errorSchema,
    default: null,
  },
});

datasetAnalysisSchema.plugin(decimalTransformPlugin);
datasetAnalysisSchema.plugin(tenantScopePlugin);

datasetAnalysisSchema.index({
  organizationId: 1,
  businessId: 1,
  createdAt: -1,
});
datasetAnalysisSchema.index(
  { organizationId: 1, fileId: 1 },
  { unique: true },
);

const DatasetAnalysis = mongoose.model(
  "DatasetAnalysis",
  datasetAnalysisSchema,
);
export default DatasetAnalysis;
