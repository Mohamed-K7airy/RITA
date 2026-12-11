import { z } from "zod";
import { CHANNEL_TYPES } from "../config/taxonomy.js";
import { toDecimal } from "../utils/money.js";

const NON_NEG_DECIMAL_REGEX = /^\d+(?:\.\d+)?$/;
const CANONICAL_KEY_REGEX = /^[a-z][a-z0-9_]{1,63}$/;
const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const nonNegDecimalStr = z
  .string()
  .trim()
  .regex(NON_NEG_DECIMAL_REGEX, "Must be a non-negative decimal string");

const bilingualLabelSchema = z
  .object({
    en: z.string().trim().max(120).optional().default(""),
    ar: z.string().trim().max(120).optional().default(""),
  })
  .strict()
  .refine((v) => Boolean(v.en || v.ar), {
    message: "Provide at least en or ar label",
  });

const responseCurveSchema = z
  .object({
    model: z.literal("piecewise_linear_concave").default("piecewise_linear_concave"),
    fittedFrom: z.enum(["user_data", "estimated", "computed"]).default("estimated"),
    version: z.number().int().min(1).default(1),
    segments: z
      .array(
        z
          .object({
            upTo: nonNegDecimalStr,
            marginalReturn: nonNegDecimalStr,
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict()
  .superRefine((curve, ctx) => {
    let prevUpTo = toDecimal(0);
    let prevMarginal = null;
    curve.segments.forEach((seg, idx) => {
      const upTo = toDecimal(seg.upTo);
      const marginal = toDecimal(seg.marginalReturn);
      if (upTo.lte(prevUpTo)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["segments", idx, "upTo"],
          message: "upTo must be strictly increasing and > 0",
        });
      }
      if (prevMarginal !== null && marginal.gt(prevMarginal)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["segments", idx, "marginalReturn"],
          message: "marginalReturn must be non-increasing for concave curve",
        });
      }
      prevUpTo = upTo;
      prevMarginal = marginal;
    });
  });

const checkSpendBounds = (val, ctx) => {
  if (
    val.minSpend !== undefined &&
    val.minSpend !== null &&
    val.maxSpend !== undefined &&
    val.maxSpend !== null
  ) {
    if (toDecimal(val.minSpend).gt(toDecimal(val.maxSpend))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["minSpend"],
        message: "minSpend must be <= maxSpend",
      });
    }
  }
};

export const channelIdParamsSchema = z.object({
  businessId: z.string().regex(OBJECT_ID_REGEX, "Invalid businessId"),
  id: z.string().regex(OBJECT_ID_REGEX, "Invalid channel id"),
});

export const createChannelSchema = z
  .object({
    key: z
      .string()
      .trim()
      .regex(CANONICAL_KEY_REGEX, "key must match ^[a-z][a-z0-9_]{1,63}$"),
    label: bilingualLabelSchema,
    type: z.enum(CHANNEL_TYPES),
    currentSpend: nonNegDecimalStr,
    minSpend: nonNegDecimalStr.nullable().optional(),
    maxSpend: nonNegDecimalStr.nullable().optional(),
    responseCurve: responseCurveSchema.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .superRefine(checkSpendBounds);

export const updateChannelSchema = z
  .object({
    label: bilingualLabelSchema.optional(),
    type: z.enum(CHANNEL_TYPES).optional(),
    currentSpend: nonNegDecimalStr.optional(),
    minSpend: nonNegDecimalStr.nullable().optional(),
    maxSpend: nonNegDecimalStr.nullable().optional(),
    responseCurve: responseCurveSchema.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .superRefine(checkSpendBounds);
