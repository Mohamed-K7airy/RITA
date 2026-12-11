import mongoose from "mongoose";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const reviewQueueItemSchema = new mongoose.Schema({
  reportId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Report",
    required: true,
    unique: true,
    immutable: true,
  },
  status: {
    type: String,
    enum: ["pending", "in_review", "approved", "rejected"],
    default: "pending",
    required: true,
  },
  assignedTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  priority: {
    type: String,
    enum: ["normal", "high"],
    default: "normal",
    required: true,
  },
  notes: {
    type: String,
    trim: true,
    maxlength: 2000,
    default: "",
  },
  resolvedAt: {
    type: Date,
    default: null,
  },
});

reviewQueueItemSchema.plugin(decimalTransformPlugin);
reviewQueueItemSchema.plugin(tenantScopePlugin);

reviewQueueItemSchema.index({ status: 1, priority: -1, createdAt: 1 });
reviewQueueItemSchema.index({ organizationId: 1, reportId: 1 }, { unique: true });

const ReviewQueueItem = mongoose.model(
  "ReviewQueueItem",
  reviewQueueItemSchema,
);
export default ReviewQueueItem;
