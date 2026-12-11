import mongoose from "mongoose";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const bilingualSchema = new mongoose.Schema(
  {
    en: { type: String, trim: true, maxlength: 1000, default: "" },
    ar: { type: String, trim: true, maxlength: 1000, default: "" },
  },
  { _id: false },
);

const planStepSchema = new mongoose.Schema(
  {
    stepId: { type: String, required: true, trim: true, maxlength: 64 },
    order: {
      type: Number,
      required: true,
      min: 1,
      max: 3,
      validate: { validator: Number.isInteger, message: "order must be 1-3" },
    },
    title: {
      type: bilingualSchema,
      required: true,
      validate: {
        validator: (v) => Boolean(v && (v.en?.trim() || v.ar?.trim())),
        message: "Step title requires en or ar",
      },
    },
    description: {
      type: bilingualSchema,
      default: () => ({ en: "", ar: "" }),
    },
    playbookId: { type: String, trim: true, default: null },
    // R-08: pin exact playbook version on steps
    playbookVersion: { type: Number, min: 1, default: null },
    successMetricKey: { type: String, trim: true, default: null },
    baselineValue: { type: mongoose.Schema.Types.Decimal128, default: null },
    targetValue: { type: mongoose.Schema.Types.Decimal128, default: null },
    status: {
      type: String,
      enum: ["todo", "in_progress", "done", "skipped"],
      default: "todo",
      required: true,
    },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { _id: false },
);

const actionPlanSchema = new mongoose.Schema({
  businessId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Business",
    required: true,
    immutable: true,
  },
  version: {
    type: Number,
    required: true,
    min: 1,
    validate: { validator: Number.isInteger, message: "version must be integer" },
  },
  status: {
    type: String,
    enum: ["draft", "active", "completed", "superseded"],
    default: "draft",
    required: true,
  },
  // R-04: boolean equality key for portable partial unique index
  isActive: {
    type: Boolean,
    default: false,
    required: true,
  },
  steps: {
    type: [planStepSchema],
    required: true,
    validate: {
      validator: (arr) => Array.isArray(arr) && arr.length >= 1 && arr.length <= 3,
      message: "ActionPlan must contain between 1 and 3 steps",
    },
  },
  sourceComputationIds: {
    type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Computation" }],
    default: [],
  },
  conversationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Conversation",
    default: null,
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
});

actionPlanSchema.pre("validate", function syncIsActive() {
  this.isActive = this.status === "active";
});

actionPlanSchema.plugin(decimalTransformPlugin);
actionPlanSchema.plugin(tenantScopePlugin);

actionPlanSchema.index({ organizationId: 1, businessId: 1, status: 1 });
actionPlanSchema.index(
  { organizationId: 1, businessId: 1, version: -1 },
  { unique: true },
);
actionPlanSchema.index(
  { organizationId: 1, businessId: 1 },
  {
    unique: true,
    partialFilterExpression: { isActive: true },
    name: "unique_single_active_plan_per_business",
  },
);

const ActionPlan = mongoose.model("ActionPlan", actionPlanSchema);
export default ActionPlan;
