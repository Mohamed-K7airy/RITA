import mongoose from "mongoose";
import { LOCALES } from "../config/taxonomy.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const conversationSchema = new mongoose.Schema({
  businessId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Business",
    required: true,
    immutable: true,
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    immutable: true,
  },
  title: {
    type: String,
    trim: true,
    maxlength: 140,
    default: "",
  },
  locale: {
    type: String,
    enum: LOCALES,
    default: "en",
    required: true,
  },
  status: {
    type: String,
    enum: ["active", "archived"],
    default: "active",
    required: true,
  },
  processingState: {
    type: String,
    enum: ["idle", "processing", "failed"],
    default: "idle",
    required: true,
  },
  // Replaces LangGraph orchestratorThreadId (R-12)
  contextSummary: {
    type: String,
    maxlength: 4000,
    default: "",
  },
  lastMessageAt: {
    type: Date,
    default: Date.now,
    required: true,
  },
  messageCount: {
    type: Number,
    default: 0,
    min: 0,
    required: true,
  },
  seqCounter: {
    type: Number,
    default: 0,
    min: 0,
    required: true,
  },
});

conversationSchema.plugin(decimalTransformPlugin);
conversationSchema.plugin(tenantScopePlugin);

conversationSchema.index({
  organizationId: 1,
  businessId: 1,
  lastMessageAt: -1,
});
conversationSchema.index({ organizationId: 1, userId: 1, lastMessageAt: -1 });

const Conversation = mongoose.model("Conversation", conversationSchema);
export default Conversation;
