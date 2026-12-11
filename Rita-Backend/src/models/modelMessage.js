import mongoose from "mongoose";
import { PROVENANCE_TYPES } from "../config/taxonomy.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const artifactSchema = new mongoose.Schema(
  {
    kind: {
      type: String,
      enum: ["computation", "plan", "report", "fact_patch"],
      required: true,
    },
    refId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
  },
  { _id: false },
);

// R-13: Expanded trust metadata for Q1 policy
const trustSchema = new mongoose.Schema(
  {
    state: {
      type: String,
      enum: ["verified", "partial", "unverified"],
      required: true,
    },
    verified: { type: Number, default: 0, min: 0 },
    unverified: { type: Number, default: 0, min: 0 },
    masked: { type: Number, default: 0, min: 0 },
    repairAttempts: { type: Number, default: 0, min: 0 },
  },
  { _id: false },
);

const bindingSchema = new mongoose.Schema(
  {
    bindingId: { type: String, required: true },
    factId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Fact",
      default: null,
    },
    computationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Computation",
      default: null,
    },
    key: { type: String, default: "" },
    rawValue: { type: String, required: true },
    formattedValue: { type: String, required: true },
    provenanceType: {
      type: String,
      enum: PROVENANCE_TYPES,
      required: true,
    },
  },
  { _id: false },
);

const usageSchema = new mongoose.Schema(
  {
    model: { type: String, default: "" },
    inputTokens: { type: Number, default: 0, min: 0 },
    outputTokens: { type: Number, default: 0, min: 0 },
    costUsd: { type: mongoose.Schema.Types.Decimal128, default: null },
    latencyMs: { type: Number, default: 0, min: 0 },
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

const messageSchema = new mongoose.Schema({
  conversationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Conversation",
    required: true,
    immutable: true,
  },
  seq: {
    type: Number,
    required: true,
    min: 1,
    immutable: true,
    validate: { validator: Number.isInteger, message: "seq must be integer" },
  },
  role: {
    type: String,
    enum: ["user", "assistant", "system", "tool"],
    required: true,
    immutable: true,
  },
  content: {
    type: String,
    default: "",
    maxlength: 20000,
  },
  status: {
    type: String,
    enum: ["pending", "streaming", "completed", "failed", "aborted"],
    default: "completed",
    required: true,
  },
  clientMessageId: {
    type: String,
    trim: true,
    maxlength: 128,
    default: undefined,
  },
  artifacts: {
    type: [artifactSchema],
    default: [],
  },
  trust: {
    type: trustSchema,
    default: null,
  },
  bindings: {
    type: [bindingSchema],
    default: [],
  },
  usage: {
    type: usageSchema,
    default: null,
  },
  error: {
    type: errorSchema,
    default: null,
  },
});

messageSchema.plugin(decimalTransformPlugin);
messageSchema.plugin(tenantScopePlugin);

messageSchema.index(
  { organizationId: 1, conversationId: 1, seq: 1 },
  { unique: true },
);
// R-04: portable $type: 'string' partial unique index for clientMessageId idempotency
messageSchema.index(
  { organizationId: 1, conversationId: 1, clientMessageId: 1 },
  {
    unique: true,
    partialFilterExpression: { clientMessageId: { $type: "string" } },
    name: "unique_client_message_id_per_conversation",
  },
);
// R-24: fast monthly AI quota counting per organization
messageSchema.index({ organizationId: 1, role: 1, createdAt: -1 });

const Message = mongoose.model("Message", messageSchema);
export default Message;
