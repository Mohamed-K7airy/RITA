import mongoose from "mongoose";
import env from "../config/env.js";
import {
  CURRENCIES,
  DEFAULT_PLAN_LIMITS,
  LOCALES,
  ORG_STATUSES,
} from "../config/taxonomy.js";
import { isValidTimezone } from "../utils/timezone.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";

const planLimitsSchema = new mongoose.Schema(
  {
    maxBusinesses: {
      type: Number,
      default: DEFAULT_PLAN_LIMITS.maxBusinesses,
      min: 1,
      validate: { validator: Number.isInteger, message: "Must be an integer" },
    },
    maxMembers: {
      type: Number,
      default: DEFAULT_PLAN_LIMITS.maxMembers,
      min: 1,
      validate: { validator: Number.isInteger, message: "Must be an integer" },
    },
    reportsPerMonth: {
      type: Number,
      default: DEFAULT_PLAN_LIMITS.reportsPerMonth,
      min: 0,
      validate: { validator: Number.isInteger, message: "Must be an integer" },
    },
    aiMessagesPerMonth: {
      type: Number,
      default: DEFAULT_PLAN_LIMITS.aiMessagesPerMonth,
      min: 0,
      validate: { validator: Number.isInteger, message: "Must be an integer" },
    },
  },
  { _id: false },
);

const organizationSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, "Organization name is required"],
    trim: true,
    minlength: 2,
    maxlength: 120,
  },
  slug: {
    type: String,
    required: [true, "Organization slug is required"],
    unique: true,
    lowercase: true,
    trim: true,
    minlength: 2,
    maxlength: 80,
    match: [/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Invalid organization slug"],
  },
  ownerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: [true, "Organization ownerId is required"],
  },
  countryCode: {
    type: String,
    uppercase: true,
    trim: true,
    match: [/^[A-Z]{2}$/, "countryCode must be ISO-3166 alpha-2"],
  },
  defaultCurrency: {
    type: String,
    enum: CURRENCIES,
    default: "USD",
    required: true,
  },
  defaultLocale: {
    type: String,
    enum: LOCALES,
    default: "en",
    required: true,
  },
  timezone: {
    type: String,
    default: () => env.DEFAULT_TIMEZONE,
    required: true,
    validate: {
      validator: isValidTimezone,
      message: "Invalid IANA timezone",
    },
  },
  weekStartsOn: {
    type: Number,
    default: () => env.DEFAULT_WEEK_STARTS_ON,
    required: true,
    min: 0,
    max: 6,
    validate: {
      validator: Number.isInteger,
      message: "weekStartsOn must be an integer between 0 and 6",
    },
  },
  status: {
    type: String,
    enum: ORG_STATUSES,
    default: "active",
    required: true,
  },
  planLimits: {
    type: planLimitsSchema,
    default: () => ({ ...DEFAULT_PLAN_LIMITS }),
    required: true,
  },
});

organizationSchema.plugin(decimalTransformPlugin);

organizationSchema.index({ ownerId: 1 });
organizationSchema.index({ status: 1 });

const Organization = mongoose.model("Organization", organizationSchema);
export default Organization;
