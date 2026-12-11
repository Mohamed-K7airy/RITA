import { z } from "zod";
import { CURRENCIES } from "../config/taxonomy.js";
import { toDecimal } from "../utils/money.js";

const NON_NEG_DECIMAL_REGEX = /^\d+(?:\.\d+)?$/;
const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const nonNegDecimalStr = z
  .string()
  .trim()
  .regex(NON_NEG_DECIMAL_REGEX, "Must be a non-negative decimal string");

const bilingualNameSchema = z
  .object({
    en: z.string().trim().max(160).optional().default(""),
    ar: z.string().trim().max(160).optional().default(""),
  })
  .strict()
  .refine((v) => Boolean(v.en || v.ar), {
    message: "Provide at least en or ar name",
  });

const inventorySchema = z
  .object({
    onHand: z.number().int().min(0).default(0),
    reorderPoint: z.number().int().min(0).default(0),
    supplierMoq: z.number().int().min(1).default(1),
    leadTimeDays: z.number().int().min(0).default(0),
    shelfLifeDays: z.number().int().min(1).nullable().optional(),
    unitsPerStorageSlot: nonNegDecimalStr.nullable().optional(),
  })
  .strict();

const supplierSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    paymentTermsDays: z.number().int().min(0).default(0),
  })
  .strict();

const expectedReturnRateSchema = nonNegDecimalStr
  .refine((v) => toDecimal(v).lte(1), "expectedReturnRate must be <= 1")
  .nullable()
  .optional();

export const productIdParamsSchema = z.object({
  businessId: z.string().regex(OBJECT_ID_REGEX, "Invalid businessId"),
  id: z.string().regex(OBJECT_ID_REGEX, "Invalid product id"),
});

export const createProductSchema = z
  .object({
    sku: z.string().trim().min(1).max(64),
    name: bilingualNameSchema,
    category: z.string().trim().max(100).optional(),
    price: nonNegDecimalStr,
    unitCost: nonNegDecimalStr,
    currency: z.enum(CURRENCIES),
    expectedReturnRate: expectedReturnRateSchema,
    isActive: z.boolean().optional(),
    inventory: inventorySchema.nullable().optional(),
    supplier: supplierSchema.nullable().optional(),
  })
  .strict();

export const updateProductSchema = createProductSchema.partial().strict();
