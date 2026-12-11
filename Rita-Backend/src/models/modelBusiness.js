import mongoose from "mongoose";
import {
  BOTTLENECKS,
  BUSINESS_NICHES,
  BUSINESS_STAGES,
  CURRENCIES,
  LOCALES,
} from "../config/taxonomy.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const businessSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, "Business name is required"],
    trim: true,
    minlength: 2,
    maxlength: 120,
  },
  niche: {
    type: String,
    enum: BUSINESS_NICHES,
    required: [true, "Business niche is required"],
  },
  country: {
    type: String,
    uppercase: true,
    trim: true,
    match: [/^[A-Z]{2}$/, "country must be ISO-3166 alpha-2"],
  },
  baseCurrency: {
    type: String,
    enum: CURRENCIES,
    required: [true, "baseCurrency is required"],
  },
  locale: {
    type: String,
    enum: LOCALES,
    default: "en",
    required: true,
  },
  stage: {
    type: String,
    enum: BUSINESS_STAGES,
    default: null,
  },
  bottleneck: {
    type: String,
    enum: [...BOTTLENECKS, null],
    default: null,
  },
  channelsUsed: {
    type: [String],
    default: [],
  },
  profileVersion: {
    type: Number,
    default: 0,
    min: 0,
    required: true,
    validate: {
      validator: Number.isInteger,
      message: "profileVersion must be an integer",
    },
  },
  diagnosticCompletedAt: {
    type: Date,
    default: null,
  },
  isDeleted: {
    type: Boolean,
    default: false,
    required: true,
  },
  deletedAt: {
    type: Date,
    default: null,
  },
});

businessSchema.plugin(decimalTransformPlugin);
businessSchema.plugin(tenantScopePlugin);

businessSchema.index({ organizationId: 1, isDeleted: 1, createdAt: -1 });

const Business = mongoose.model("Business", businessSchema);
export default Business;
