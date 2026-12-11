import mongoose from "mongoose";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const reportedMetricSchema = new mongoose.Schema(
  {
    factKey: {
      type: String,
      required: true,
      trim: true,
      match: /^[a-z][a-z0-9_]{1,63}$/,
    },
    actual: { type: mongoose.Schema.Types.Decimal128, required: true },
    expected: { type: mongoose.Schema.Types.Decimal128, default: null },
  },
  { _id: false },
);

const stepUpdateSchema = new mongoose.Schema(
  {
    stepId: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ["todo", "in_progress", "done", "skipped"],
      required: true,
    },
  },
  { _id: false },
);

const checkInSchema = new mongoose.Schema({
  businessId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Business",
    required: true,
    immutable: true,
  },
  planId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "ActionPlan",
    required: true,
  },
  // Computed using organization timezone + weekStartsOn (Q9 / R-16)
  weekStart: {
    type: Date,
    required: true,
  },
  reportedMetrics: {
    type: [reportedMetricSchema],
    required: true,
    validate: {
      validator: (arr) => Array.isArray(arr) && arr.length > 0,
      message: "At least one reported metric is required",
    },
  },
  stepUpdates: {
    type: [stepUpdateSchema],
    default: [],
  },
  notes: {
    type: String,
    trim: true,
    maxlength: 2000,
    default: "",
  },
  resultingComputationIds: {
    type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Computation" }],
    default: [],
  },
  submittedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
});

checkInSchema.plugin(decimalTransformPlugin);
checkInSchema.plugin(tenantScopePlugin);

checkInSchema.index(
  { organizationId: 1, businessId: 1, weekStart: 1 },
  { unique: true },
);

const CheckIn = mongoose.model("CheckIn", checkInSchema);
export default CheckIn;
