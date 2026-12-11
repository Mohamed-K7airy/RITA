import { z } from "zod";
import {
  CURRENCIES,
  FACT_UNITS,
  PROVENANCE_TYPES,
} from "../config/taxonomy.js";

const DECIMAL_STR_REGEX = /^-?\d+(?:\.\d+)?$/;
const CANONICAL_KEY_REGEX = /^[a-z][a-z0-9_]{1,63}$/;
const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;
const NUMERIC_UNITS = new Set(["currency", "ratio", "percent", "count", "days"]);

const factItemSchema = z
  .object({
    key: z
      .string()
      .trim()
      .regex(
        CANONICAL_KEY_REGEX,
        "key must match ^[a-z][a-z0-9_]{1,63}$",
      ),
    valueNumber: z
      .string()
      .trim()
      .regex(DECIMAL_STR_REGEX, "valueNumber must be a valid decimal string")
      .optional(),
    valueText: z.string().max(2000).optional(),
    valueBool: z.boolean().optional(),
    unit: z.enum(FACT_UNITS),
    currency: z.enum(CURRENCIES).nullable().optional(),
    provenanceType: z.enum(PROVENANCE_TYPES),
    sourceRef: z.string().trim().min(1).max(500),
    sourceUrl: z.string().trim().url().max(1000).nullable().optional(),
    computationId: z
      .string()
      .regex(OBJECT_ID_REGEX, "Invalid computationId")
      .nullable()
      .optional(),
    confidence: z.number().min(0).max(1),
    asOf: z.string().datetime({ offset: true }).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    const valueCount = [
      val.valueNumber !== undefined,
      val.valueText !== undefined,
      val.valueBool !== undefined,
    ].filter(Boolean).length;

    if (valueCount !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["valueNumber"],
        message: "Provide exactly one of valueNumber, valueText, or valueBool",
      });
    }

    if (NUMERIC_UNITS.has(val.unit) && val.valueNumber === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["valueNumber"],
        message: `unit '${val.unit}' requires valueNumber`,
      });
    }
    if (val.unit === "text" && val.valueText === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["valueText"],
        message: "unit 'text' requires valueText",
      });
    }
    if (val.unit === "bool" && val.valueBool === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["valueBool"],
        message: "unit 'bool' requires valueBool",
      });
    }

    if (val.unit === "currency" && !val.currency) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["currency"],
        message: "currency is required when unit is 'currency'",
      });
    }
    if (val.unit !== "currency" && val.currency) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["currency"],
        message: "currency is only valid when unit is 'currency'",
      });
    }

    if (val.provenanceType === "sourced" && !val.sourceUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["sourceUrl"],
        message: "sourceUrl is required for sourced facts",
      });
    }

    if (
      (val.provenanceType === "computed" ||
        val.provenanceType === "optimized") &&
      !val.computationId
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["computationId"],
        message: `computationId is required for ${val.provenanceType} facts`,
      });
    }

    if (val.provenanceType === "estimated" && val.confidence > 0.7) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["confidence"],
        message: "confidence must be <= 0.7 for estimated facts",
      });
    }
  });

export const upsertFactsSchema = z
  .object({
    facts: z.array(factItemSchema).min(1).max(50),
  })
  .strict();

export const factKeyParamsSchema = z.object({
  businessId: z.string().regex(OBJECT_ID_REGEX, "Invalid businessId"),
  key: z.string().regex(CANONICAL_KEY_REGEX, "Invalid fact key"),
});
