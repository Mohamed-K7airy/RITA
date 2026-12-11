import mongoose from "mongoose";
import { CHANNEL_TYPES } from "../config/taxonomy.js";
import { toDecimal } from "../utils/money.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const CANONICAL_KEY_REGEX = /^[a-z][a-z0-9_]{1,63}$/;

const bilingualLabelSchema = new mongoose.Schema(
  {
    en: { type: String, trim: true, maxlength: 120, default: "" },
    ar: { type: String, trim: true, maxlength: 120, default: "" },
  },
  { _id: false },
);

const curveSegmentSchema = new mongoose.Schema(
  {
    upTo: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
    },
    marginalReturn: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
    },
  },
  { _id: false },
);

const responseCurveSchema = new mongoose.Schema(
  {
    model: {
      type: String,
      enum: ["piecewise_linear_concave"],
      default: "piecewise_linear_concave",
      required: true,
    },
    segments: {
      type: [curveSegmentSchema],
      required: true,
      validate: {
        validator: (segments) => {
          if (!Array.isArray(segments) || segments.length === 0) return false;
          let prevUpTo = toDecimal(0);
          let prevMarginal = null;
          for (const seg of segments) {
            const upTo = toDecimal(seg.upTo);
            const marginal = toDecimal(seg.marginalReturn);
            if (upTo.lte(prevUpTo) || marginal.lt(0)) return false;
            if (prevMarginal !== null && marginal.gt(prevMarginal)) {
              return false; // Must be non-increasing for concavity
            }
            prevUpTo = upTo;
            prevMarginal = marginal;
          }
          return true;
        },
        message:
          "responseCurve segments must have strictly increasing upTo > 0 and non-increasing marginalReturn >= 0",
      },
    },
    fittedFrom: {
      type: String,
      enum: ["user_data", "estimated", "computed"],
      default: "estimated",
      required: true,
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
      validate: { validator: Number.isInteger, message: "version must be integer" },
    },
  },
  { _id: false },
);

const marketingChannelSchema = new mongoose.Schema({
  businessId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Business",
    required: true,
    immutable: true,
  },
  key: {
    type: String,
    required: [true, "Channel key is required"],
    trim: true,
    match: [
      CANONICAL_KEY_REGEX,
      "Channel key must be canonical snake_case (^[a-z][a-z0-9_]{1,63}$)",
    ],
  },
  label: {
    type: bilingualLabelSchema,
    required: [true, "Channel label is required"],
    validate: {
      validator: (v) => Boolean(v && (v.en?.trim() || v.ar?.trim())),
      message: "Channel label requires at least en or ar",
    },
  },
  type: {
    type: String,
    enum: CHANNEL_TYPES,
    required: [true, "Channel type is required"],
  },
  currentSpend: {
    type: mongoose.Schema.Types.Decimal128,
    required: [true, "currentSpend is required"],
  },
  minSpend: {
    type: mongoose.Schema.Types.Decimal128,
    default: null,
  },
  maxSpend: {
    type: mongoose.Schema.Types.Decimal128,
    default: null,
  },
  responseCurve: {
    type: responseCurveSchema,
    default: null,
  },
  isActive: {
    type: Boolean,
    default: true,
    required: true,
  },
});

marketingChannelSchema.pre("validate", function validateSpendBounds() {
  if (this.currentSpend !== undefined && this.currentSpend !== null) {
    if (toDecimal(this.currentSpend).lt(0)) {
      this.invalidate("currentSpend", "currentSpend must be >= 0");
    }
  }
  if (this.minSpend !== undefined && this.minSpend !== null) {
    if (toDecimal(this.minSpend).lt(0)) {
      this.invalidate("minSpend", "minSpend must be >= 0");
    }
  }
  if (this.maxSpend !== undefined && this.maxSpend !== null) {
    if (toDecimal(this.maxSpend).lt(0)) {
      this.invalidate("maxSpend", "maxSpend must be >= 0");
    }
  }
  if (
    this.minSpend !== undefined &&
    this.minSpend !== null &&
    this.maxSpend !== undefined &&
    this.maxSpend !== null
  ) {
    if (toDecimal(this.minSpend).gt(toDecimal(this.maxSpend))) {
      this.invalidate("minSpend", "minSpend must be <= maxSpend");
    }
  }
});

marketingChannelSchema.plugin(decimalTransformPlugin);
marketingChannelSchema.plugin(tenantScopePlugin);

marketingChannelSchema.index(
  { organizationId: 1, businessId: 1, key: 1 },
  { unique: true },
);
marketingChannelSchema.index({ organizationId: 1, businessId: 1, isActive: 1 });

const MarketingChannel = mongoose.model(
  "MarketingChannel",
  marketingChannelSchema,
);
export default MarketingChannel;
