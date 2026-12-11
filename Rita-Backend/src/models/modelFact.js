import mongoose from "mongoose";
import {
  CURRENCIES,
  FACT_UNITS,
  PROVENANCE_TYPES,
} from "../config/taxonomy.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const CANONICAL_KEY_REGEX = /^[a-z][a-z0-9_]{1,63}$/;
const NUMERIC_UNITS = new Set(["currency", "ratio", "percent", "count", "days"]);

const factSchema = new mongoose.Schema({
  businessId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Business",
    required: true,
    immutable: true,
  },
  key: {
    type: String,
    required: [true, "Fact key is required"],
    trim: true,
    immutable: true,
    match: [
      CANONICAL_KEY_REGEX,
      "Fact key must be canonical snake_case (^[a-z][a-z0-9_]{1,63}$)",
    ],
  },
  valueNumber: {
    type: mongoose.Schema.Types.Decimal128,
    default: undefined,
  },
  valueText: {
    type: String,
    maxlength: 2000,
    default: undefined,
  },
  valueBool: {
    type: Boolean,
    default: undefined,
  },
  unit: {
    type: String,
    enum: FACT_UNITS,
    required: [true, "Fact unit is required"],
  },
  currency: {
    type: String,
    enum: [...CURRENCIES, null],
    default: null,
  },
  provenanceType: {
    type: String,
    enum: PROVENANCE_TYPES,
    required: [true, "provenanceType is required"],
  },
  sourceRef: {
    type: String,
    required: [true, "sourceRef is required"],
    trim: true,
    maxlength: 500,
  },
  sourceUrl: {
    type: String,
    trim: true,
    maxlength: 1000,
    default: null,
  },
  computationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Computation",
    default: null,
  },
  // No default confidence (R-19: Blueprint uses 0.95 for some user_data)
  confidence: {
    type: Number,
    required: [true, "confidence is required"],
    min: 0,
    max: 1,
  },
  asOf: {
    type: Date,
    required: [true, "asOf is required"],
  },
  version: {
    type: Number,
    required: true,
    min: 1,
    validate: { validator: Number.isInteger, message: "version must be integer" },
  },
  isCurrent: {
    type: Boolean,
    default: true,
    required: true,
  },
  supersededBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Fact",
    default: null,
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
});

factSchema.pre("validate", function validateFactInvariants() {
  const presentValues = [
    this.valueNumber !== undefined && this.valueNumber !== null,
    this.valueText !== undefined && this.valueText !== null,
    this.valueBool !== undefined && this.valueBool !== null,
  ].filter(Boolean).length;

  if (presentValues !== 1) {
    this.invalidate(
      "valueNumber",
      "Exactly one of valueNumber, valueText, or valueBool must be provided",
    );
  }

  if (NUMERIC_UNITS.has(this.unit) && this.valueNumber === undefined) {
    this.invalidate("valueNumber", `unit '${this.unit}' requires valueNumber`);
  }
  if (this.unit === "text" && this.valueText === undefined) {
    this.invalidate("valueText", "unit 'text' requires valueText");
  }
  if (this.unit === "bool" && this.valueBool === undefined) {
    this.invalidate("valueBool", "unit 'bool' requires valueBool");
  }

  if (this.unit === "currency" && !this.currency) {
    this.invalidate("currency", "currency is required when unit is 'currency'");
  }
  if (this.unit !== "currency" && this.currency) {
    this.invalidate("currency", "currency is only allowed when unit is 'currency'");
  }

  if (this.provenanceType === "sourced" && !this.sourceUrl) {
    this.invalidate(
      "sourceUrl",
      "sourceUrl is required when provenanceType is 'sourced'",
    );
  }

  if (
    (this.provenanceType === "computed" || this.provenanceType === "optimized") &&
    !this.computationId
  ) {
    this.invalidate(
      "computationId",
      `computationId is required when provenanceType is '${this.provenanceType}'`,
    );
  }

  if (this.provenanceType === "estimated" && this.confidence > 0.7) {
    this.invalidate(
      "confidence",
      "confidence must be <= 0.7 for estimated facts",
    );
  }
});

factSchema.plugin(decimalTransformPlugin);
factSchema.plugin(tenantScopePlugin);

factSchema.index(
  { organizationId: 1, businessId: 1, key: 1, version: -1 },
  { unique: true },
);
// R-04 & R-05: tenant key first + equality on boolean isCurrent
factSchema.index(
  { organizationId: 1, businessId: 1, key: 1 },
  {
    unique: true,
    partialFilterExpression: { isCurrent: true },
    name: "unique_current_fact_per_business_key",
  },
);
factSchema.index({
  organizationId: 1,
  businessId: 1,
  isCurrent: 1,
  provenanceType: 1,
});

const Fact = mongoose.model("Fact", factSchema);
export default Fact;
