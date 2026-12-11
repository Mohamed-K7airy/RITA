import mongoose from "mongoose";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const competitorSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    placeId: { type: String, trim: true, default: null },
    priceLevel: { type: Number, min: 0, max: 4, default: null },
    rating: { type: Number, min: 0, max: 5, default: null },
    reviewCount: { type: Number, min: 0, default: 0 },
  },
  { _id: false },
);

const geoPointSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["Point"], default: "Point" },
    coordinates: {
      type: [Number], // [lng, lat]
      validate: {
        validator: (arr) =>
          Array.isArray(arr) &&
          arr.length === 2 &&
          arr[0] >= -180 &&
          arr[0] <= 180 &&
          arr[1] >= -90 &&
          arr[1] <= 90,
        message: "Invalid GeoJSON Point coordinates [lng, lat]",
      },
    },
  },
  { _id: false },
);

const marketSignalSchema = new mongoose.Schema({
  businessId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Business",
    required: true,
    immutable: true,
  },
  // Q4: google_trends postponed in MVP; manual entry supported alongside google_places
  source: {
    type: String,
    enum: ["google_places", "google_trends", "manual"],
    required: true,
  },
  query: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200,
  },
  geo: {
    type: geoPointSchema,
    default: undefined,
  },
  competitors: {
    type: [competitorSchema],
    default: [],
  },
  trendSeries: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  saturationIndex: {
    type: mongoose.Schema.Types.Decimal128,
    default: null,
  },
  fetchedAt: {
    type: Date,
    default: Date.now,
    required: true,
  },
  // A-14: short TTL aligned with external data source caching constraints
  expiresAt: {
    type: Date,
    required: true,
  },
});

marketSignalSchema.plugin(decimalTransformPlugin);
marketSignalSchema.plugin(tenantScopePlugin);

marketSignalSchema.index({
  organizationId: 1,
  businessId: 1,
  source: 1,
  fetchedAt: -1,
});
marketSignalSchema.index({ geo: "2dsphere" }, { sparse: true });
marketSignalSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const MarketSignal = mongoose.model("MarketSignal", marketSignalSchema);
export default MarketSignal;
