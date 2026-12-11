import mongoose from "mongoose";
import { CURRENCIES } from "../config/taxonomy.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const paymentSchema = new mongoose.Schema({
  subscriptionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Subscription",
    default: null,
  },
  amount: {
    type: mongoose.Schema.Types.Decimal128,
    required: true,
  },
  currency: {
    type: String,
    enum: CURRENCIES,
    required: true,
  },
  status: {
    type: String,
    enum: ["pending", "paid", "failed", "refunded"],
    required: true,
  },
  provider: {
    type: String,
    required: true,
    trim: true,
    maxlength: 64,
  },
  providerPaymentId: {
    type: String,
    required: true,
    trim: true,
    maxlength: 160,
  },
  providerEventId: {
    type: String,
    required: true,
    trim: true,
    maxlength: 160,
  },
  paidAt: {
    type: Date,
    default: null,
  },
  receiptFileId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "File",
    default: null,
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
});

paymentSchema.plugin(decimalTransformPlugin);
paymentSchema.plugin(tenantScopePlugin);

// Idempotent payment & webhook deduplication (Database design §3.26)
paymentSchema.index(
  { provider: 1, providerPaymentId: 1 },
  { unique: true },
);
paymentSchema.index(
  { provider: 1, providerEventId: 1 },
  { unique: true },
);
paymentSchema.index({ organizationId: 1, paidAt: -1 });

const Payment = mongoose.model("Payment", paymentSchema);
export default Payment;
