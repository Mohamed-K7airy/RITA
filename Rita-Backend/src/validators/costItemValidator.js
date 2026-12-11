import { z } from "zod";
import {
  COST_CATEGORIES,
  COST_PERIODS,
  CURRENCIES,
  PROVENANCE_TYPES,
} from "../config/taxonomy.js";

const NON_NEG_DECIMAL_REGEX = /^\d+(?:\.\d+)?$/;
const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const nonNegDecimalStr = z
  .string()
  .trim()
  .regex(NON_NEG_DECIMAL_REGEX, "Must be a non-negative decimal string");

const checkDateRange = (val, ctx) => {
  if (val.effectiveFrom && val.effectiveTo) {
    if (new Date(val.effectiveTo) < new Date(val.effectiveFrom)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["effectiveTo"],
        message: "effectiveTo must be >= effectiveFrom",
      });
    }
  }
};

export const costItemIdParamsSchema = z.object({
  businessId: z.string().regex(OBJECT_ID_REGEX, "Invalid businessId"),
  id: z.string().regex(OBJECT_ID_REGEX, "Invalid costItem id"),
});

export const createCostItemSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    category: z.enum(COST_CATEGORIES),
    amount: nonNegDecimalStr,
    currency: z.enum(CURRENCIES),
    period: z.enum(COST_PERIODS),
    channelId: z
      .string()
      .regex(OBJECT_ID_REGEX, "Invalid channelId")
      .nullable()
      .optional(),
    provenanceType: z.enum(PROVENANCE_TYPES).optional(),
    effectiveFrom: z.string().datetime({ offset: true }),
    effectiveTo: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .strict()
  .superRefine(checkDateRange);

export const updateCostItemSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    category: z.enum(COST_CATEGORIES).optional(),
    amount: nonNegDecimalStr.optional(),
    currency: z.enum(CURRENCIES).optional(),
    period: z.enum(COST_PERIODS).optional(),
    channelId: z
      .string()
      .regex(OBJECT_ID_REGEX, "Invalid channelId")
      .nullable()
      .optional(),
    provenanceType: z.enum(PROVENANCE_TYPES).optional(),
    effectiveFrom: z.string().datetime({ offset: true }).optional(),
    effectiveTo: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .strict()
  .superRefine(checkDateRange);
