import mongoose from "mongoose";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

export const COMPUTATION_KINDS = Object.freeze(["engine", "optimization"]);

export const COMPUTATION_MODELS = Object.freeze([
  "unit_economics_scenarios",
  "cashflow_runway",
  "budget_allocation",
  "pricing_product_mix",
  "inventory_cashflow",
  "sales_capacity",
]);

export const SOLVER_STATUSES = Object.freeze([
  "OPTIMAL",
  "FEASIBLE",
  "INFEASIBLE",
  "UNBOUNDED",
  "TIMEOUT",
  "ERROR",
  "RELAXED",
]);

const objectiveSchema = new mongoose.Schema(
  {
    current: { type: mongoose.Schema.Types.Decimal128, default: null },
    optimal: { type: mongoose.Schema.Types.Decimal128, default: null },
    upliftPct: { type: mongoose.Schema.Types.Decimal128, default: null },
  },
  { _id: false },
);

const bindingConstraintSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    shadowPrice: { type: mongoose.Schema.Types.Decimal128, required: true },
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

const computationSchema = new mongoose.Schema({
  businessId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Business",
    required: true,
    immutable: true,
  },
  kind: {
    type: String,
    enum: COMPUTATION_KINDS,
    required: true,
    immutable: true,
  },
  model: {
    type: String,
    enum: COMPUTATION_MODELS,
    required: true,
    immutable: true,
  },
  modelVersion: {
    type: String,
    required: true,
    trim: true,
    immutable: true,
  },
  inputSnapshot: {
    type: mongoose.Schema.Types.Mixed,
    required: true,
    immutable: true,
  },
  inputHash: {
    type: String,
    required: true,
    trim: true,
    immutable: true,
  },
  status: {
    type: String,
    enum: ["completed", "failed"],
    required: true,
    immutable: true,
  },
  solverStatus: {
    type: String,
    enum: [...SOLVER_STATUSES, null],
    default: null,
    immutable: true,
  },
  output: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
    immutable: true,
  },
  objective: {
    type: objectiveSchema,
    default: null,
    immutable: true,
  },
  bindingConstraints: {
    type: [bindingConstraintSchema],
    default: [],
    immutable: true,
  },
  relaxation: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
    immutable: true,
  },
  solveTimeMs: {
    type: Number,
    default: null,
    min: 0,
    immutable: true,
  },
  error: {
    type: errorSchema,
    default: null,
    immutable: true,
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
    immutable: true,
  },
});

computationSchema.plugin(decimalTransformPlugin);
computationSchema.plugin(tenantScopePlugin);

// Immutable results: block updates and deletes through Mongoose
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
  computationSchema.pre(hook, function blockMutation() {
    throw new Error(`Computation is immutable: ${hook}() is not permitted`);
  });
}

computationSchema.index({
  organizationId: 1,
  businessId: 1,
  kind: 1,
  model: 1,
  createdAt: -1,
});
computationSchema.index({
  organizationId: 1,
  businessId: 1,
  model: 1,
  inputHash: 1,
  status: 1,
});

const Computation = mongoose.model("Computation", computationSchema);
export default Computation;
