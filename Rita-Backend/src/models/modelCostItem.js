import mongoose from "mongoose";
import {
  COST_CATEGORIES,
  COST_PERIODS,
  CURRENCIES,
  PROVENANCE_TYPES,
} from "../config/taxonomy.js";
import { toDecimal } from "../utils/money.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const costItemSchema = new mongoose.Schema({
  businessId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Business",
    required: true,
    immutable: true,
  },
  name: {
    type: String,
    required: [true, "Cost item name is required"],
    trim: true,
    minlength: 1,
    maxlength: 120,
  },
  category: {
    type: String,
    enum: COST_CATEGORIES,
    required: [true, "Cost category is required"],
  },
  amount: {
    type: mongoose.Schema.Types.Decimal128,
    required: [true, "Cost amount is required"],
    validate: {
      validator: (v) => v !== null && v !== undefined && toDecimal(v).gte(0),
      message: "amount must be >= 0",
    },
  },
  currency: {
    type: String,
    enum: CURRENCIES,
    required: [true, "Currency is required"],
  },
  period: {
    type: String,
    enum: COST_PERIODS,
    required: [true, "Cost period is required"],
  },
  channelId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "MarketingChannel",
    default: null,
  },
  provenanceType: {
    type: String,
    enum: PROVENANCE_TYPES,
    default: "user_data",
    required: true,
  },
  effectiveFrom: {
    type: Date,
    required: [true, "effectiveFrom is required"],
  },
  effectiveTo: {
    type: Date,
    default: null,
  },
});

costItemSchema.pre("validate", function validateEffectiveRange() {
  if (
    this.effectiveFrom &&
    this.effectiveTo &&
    this.effectiveTo < this.effectiveFrom
  ) {
    this.invalidate("effectiveTo", "effectiveTo must be >= effectiveFrom");
  }
});

costItemSchema.plugin(decimalTransformPlugin);
costItemSchema.plugin(tenantScopePlugin);

costItemSchema.index({ organizationId: 1, businessId: 1, category: 1 });
costItemSchema.index({ organizationId: 1, channelId: 1 }, { sparse: true });

const CostItem = mongoose.model("CostItem", costItemSchema);
export default CostItem;
