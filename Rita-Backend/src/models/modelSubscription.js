import mongoose from "mongoose";
import { CURRENCIES } from "../config/taxonomy.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

export const PLAN_CODES = Object.freeze([
  "founding_package",
  "weekly_followup",
]);

export const SUBSCRIPTION_STATUSES = Object.freeze([
  "trialing",
  "active",
  "past_due",
  "cancelled",
  "expired",
]);

const LIVE_STATUSES = new Set(["trialing", "active", "past_due"]);

const entitlementsSchema = new mongoose.Schema(
  {
    maxBusinesses: { type: Number, default: 1, min: 1 },
    maxMembers: { type: Number, default: 5, min: 1 },
    reportsPerMonth: { type: Number, default: 30, min: 0 },
    aiMessagesPerMonth: { type: Number, default: 500, min: 0 },
  },
  { _id: false },
);

const subscriptionSchema = new mongoose.Schema({
  planCode: {
    type: String,
    enum: PLAN_CODES,
    required: true,
  },
  status: {
    type: String,
    enum: SUBSCRIPTION_STATUSES,
    default: "active",
    required: true,
  },
  // R-04: boolean equality key for portable partial unique index
  isLive: {
    type: Boolean,
    default: true,
    required: true,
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
  interval: {
    type: String,
    enum: ["one_time", "weekly", "monthly"],
    required: true,
  },
  currentPeriodStart: { type: Date, required: true },
  currentPeriodEnd: { type: Date, required: true },
  cancelAtPeriodEnd: { type: Boolean, default: false },
  provider: { type: String, required: true, trim: true, maxlength: 64 },
  providerSubscriptionId: { type: String, trim: true, default: null },
  entitlements: {
    type: entitlementsSchema,
    default: () => ({}),
    required: true,
  },
});

subscriptionSchema.pre("validate", function syncIsLive() {
  this.isLive = LIVE_STATUSES.has(this.status);
});

subscriptionSchema.plugin(decimalTransformPlugin);
subscriptionSchema.plugin(tenantScopePlugin);

subscriptionSchema.index({ organizationId: 1, status: 1 });
subscriptionSchema.index(
  { organizationId: 1, planCode: 1 },
  {
    unique: true,
    partialFilterExpression: { isLive: true },
    name: "unique_live_subscription_per_org_plan",
  },
);

const Subscription = mongoose.model("Subscription", subscriptionSchema);
export default Subscription;
