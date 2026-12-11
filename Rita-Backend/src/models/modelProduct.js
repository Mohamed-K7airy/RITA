import mongoose from "mongoose";
import { CURRENCIES } from "../config/taxonomy.js";
import { toDecimal } from "../utils/money.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const bilingualNameSchema = new mongoose.Schema(
  {
    en: { type: String, trim: true, maxlength: 160, default: "" },
    ar: { type: String, trim: true, maxlength: 160, default: "" },
  },
  { _id: false },
);

const inventorySchema = new mongoose.Schema(
  {
    onHand: {
      type: Number,
      default: 0,
      min: 0,
      validate: { validator: Number.isInteger, message: "onHand must be integer" },
    },
    reorderPoint: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "reorderPoint must be integer",
      },
    },
    supplierMoq: {
      type: Number,
      default: 1,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "supplierMoq must be integer >= 1",
      },
    },
    leadTimeDays: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "leadTimeDays must be integer",
      },
    },
    shelfLifeDays: {
      type: Number,
      default: null,
      min: 1,
      validate: {
        validator: (v) => v === null || v === undefined || Number.isInteger(v),
        message: "shelfLifeDays must be integer",
      },
    },
    unitsPerStorageSlot: {
      type: mongoose.Schema.Types.Decimal128,
      default: null,
    },
    updatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false },
);

const supplierSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, maxlength: 120 },
    paymentTermsDays: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "paymentTermsDays must be integer",
      },
    },
  },
  { _id: false },
);

const nonNegativeDecimal = {
  validator: (v) => {
    if (v === null || v === undefined) return true;
    return toDecimal(v).gte(0);
  },
  message: "Decimal value must be >= 0",
};

const unitIntervalDecimal = {
  validator: (v) => {
    if (v === null || v === undefined) return true;
    const dec = toDecimal(v);
    return dec.gte(0) && dec.lte(1);
  },
  message: "expectedReturnRate must be between 0 and 1",
};

const productSchema = new mongoose.Schema({
  businessId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Business",
    required: true,
    immutable: true,
  },
  sku: {
    type: String,
    required: [true, "SKU is required"],
    trim: true,
    uppercase: true,
    minlength: 1,
    maxlength: 64,
  },
  name: {
    type: bilingualNameSchema,
    required: [true, "Product name is required"],
    validate: {
      validator: (v) => Boolean(v && (v.en?.trim() || v.ar?.trim())),
      message: "Product name requires at least en or ar",
    },
  },
  category: {
    type: String,
    trim: true,
    maxlength: 100,
    default: "",
  },
  price: {
    type: mongoose.Schema.Types.Decimal128,
    required: [true, "Product price is required"],
    validate: nonNegativeDecimal,
  },
  unitCost: {
    type: mongoose.Schema.Types.Decimal128,
    required: [true, "Product unitCost is required"],
    validate: nonNegativeDecimal,
  },
  currency: {
    type: String,
    enum: CURRENCIES,
    required: [true, "Currency is required"],
  },
  expectedReturnRate: {
    type: mongoose.Schema.Types.Decimal128,
    default: null,
    validate: unitIntervalDecimal,
  },
  isActive: {
    type: Boolean,
    default: true,
    required: true,
  },
  inventory: {
    type: inventorySchema,
    default: null,
  },
  supplier: {
    type: supplierSchema,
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

productSchema.plugin(decimalTransformPlugin);
productSchema.plugin(tenantScopePlugin);

// R-04: equality boolean partial unique; R-07: no text index (escaped regex used)
productSchema.index(
  { organizationId: 1, businessId: 1, sku: 1 },
  {
    unique: true,
    partialFilterExpression: { isDeleted: false },
    name: "unique_active_sku_per_business",
  },
);
productSchema.index({
  organizationId: 1,
  businessId: 1,
  isDeleted: 1,
  isActive: 1,
});

const Product = mongoose.model("Product", productSchema);
export default Product;
