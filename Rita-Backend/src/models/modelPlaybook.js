import mongoose from "mongoose";
import {
  BUSINESS_NICHES,
  PLAYBOOK_EVIDENCE_STATUSES,
} from "../config/taxonomy.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";

const localeContentSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    why: { type: String, required: true, trim: true, maxlength: 1000 },
    steps: {
      type: [String],
      required: true,
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length >= 1 && arr.length <= 10,
        message: "Playbook steps must have 1 to 10 items",
      },
    },
  },
  { _id: false },
);

const whenSchema = new mongoose.Schema(
  {
    stage: { type: [String], default: [] },
    bottleneck: { type: [String], default: [] },
    channels: { type: [String], default: [] },
  },
  { _id: false },
);

// Global read-only catalog (excluded from tenantScopePlugin)
const playbookSchema = new mongoose.Schema({
  playbookId: {
    type: String,
    required: true,
    trim: true,
    match: [/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Invalid playbookId"],
  },
  version: {
    type: Number,
    required: true,
    min: 1,
    validate: { validator: Number.isInteger, message: "version must be integer" },
  },
  niche: {
    type: [{ type: String, enum: BUSINESS_NICHES }],
    required: true,
    validate: {
      validator: (arr) => Array.isArray(arr) && arr.length > 0,
      message: "niche must contain at least one entry",
    },
  },
  when: {
    type: whenSchema,
    default: () => ({ stage: [], bottleneck: [], channels: [] }),
  },
  requiredFacts: {
    type: [String],
    default: [],
  },
  linkedOrModel: {
    type: String,
    trim: true,
    default: null,
  },
  locales: {
    en: { type: localeContentSchema, required: true },
    ar: { type: localeContentSchema, required: true },
  },
  successMetric: {
    type: String,
    required: true,
    trim: true,
    maxlength: 120,
  },
  evidenceStatus: {
    type: String,
    enum: PLAYBOOK_EVIDENCE_STATUSES,
    default: "experimental",
    required: true,
  },
  isActive: {
    type: Boolean,
    default: true,
    required: true,
  },
});

playbookSchema.plugin(decimalTransformPlugin);

// R-08: compound unique on (playbookId, version)
playbookSchema.index({ playbookId: 1, version: 1 }, { unique: true });
playbookSchema.index({ isActive: 1, niche: 1 });

const Playbook = mongoose.model("Playbook", playbookSchema);
export default Playbook;
