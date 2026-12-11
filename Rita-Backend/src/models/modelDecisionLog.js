import mongoose from "mongoose";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const decisionLogSchema = new mongoose.Schema({
  businessId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Business",
    required: true,
    immutable: true,
  },
  title: {
    type: String,
    required: [true, "Decision title is required"],
    trim: true,
    minlength: 2,
    maxlength: 200,
  },
  decision: {
    type: String,
    required: [true, "Decision text is required"],
    trim: true,
    minlength: 2,
    maxlength: 4000,
  },
  rationale: {
    type: String,
    trim: true,
    maxlength: 4000,
    default: "",
  },
  linkedComputationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Computation",
    default: null,
  },
  linkedMessageId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Message",
    default: null,
  },
  tags: {
    type: [String],
    default: [],
  },
  madeBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  decidedAt: {
    type: Date,
    default: Date.now,
    required: true,
  },
});

decisionLogSchema.plugin(decimalTransformPlugin);
decisionLogSchema.plugin(tenantScopePlugin);

decisionLogSchema.index({ organizationId: 1, businessId: 1, decidedAt: -1 });

const DecisionLog = mongoose.model("DecisionLog", decisionLogSchema);
export default DecisionLog;
