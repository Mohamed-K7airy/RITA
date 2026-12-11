import { z } from "zod";

export const OR_CONTRACT_VERSION = "1.0";

export const OR_MODELS = Object.freeze({
  BUDGET_ALLOCATION: "budget_allocation",
  PRICING_PRODUCT_MIX: "pricing_product_mix",
  INVENTORY_CASHFLOW: "inventory_cashflow",
  SALES_CAPACITY: "sales_capacity",
});

export const OR_MODEL_VALUES = Object.freeze(Object.values(OR_MODELS));

export const OR_SOLVER_STATUSES = Object.freeze([
  "OPTIMAL",
  "FEASIBLE",
  "INFEASIBLE",
  "UNBOUNDED",
  "TIMEOUT",
  "ERROR",
  "RELAXED",
]);

const DECIMAL_STR_REGEX = /^-?\d+(?:\.\d+)?$/;

export const decimalStringSchema = z
  .string()
  .regex(DECIMAL_STR_REGEX, "Must be a valid Decimal String");

export const capabilitiesResponseSchema = z
  .object({
    contractVersion: z.literal(OR_CONTRACT_VERSION),
    models: z.array(
      z
        .object({
          name: z.enum(OR_MODEL_VALUES),
          modelVersion: z.string().min(1),
        })
        .strict(),
    ),
  })
  .strict();

export const optimizeRequestSchema = z
  .object({
    contractVersion: z.literal(OR_CONTRACT_VERSION),
    requestId: z.string().min(1).max(128),
    model: z.enum(OR_MODEL_VALUES),
    inputs: z.record(z.unknown()),
    options: z
      .object({
        timeLimitMs: z.number().int().min(100).max(30000).optional(),
        returnShadowPrices: z.boolean().optional(),
        relaxIfInfeasible: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const optimizeResponseSchema = z
  .object({
    contractVersion: z.literal(OR_CONTRACT_VERSION),
    requestId: z.string().min(1),
    modelVersion: z.string().min(1),
    status: z.enum(OR_SOLVER_STATUSES),
    objective: z
      .object({
        current: decimalStringSchema,
        optimal: decimalStringSchema,
        upliftPct: decimalStringSchema,
      })
      .strict()
      .nullable()
      .optional()
      .default(null),
    solution: z.record(z.unknown()).nullable().optional().default(null),
    shadowPrices: z
      .array(
        z
          .object({
            constraint: z.string().min(1),
            value: decimalStringSchema,
          })
          .strict(),
      )
      .optional()
      .default([]),
    bindingConstraints: z.array(z.string()).optional().default([]),
    relaxation: z.record(z.unknown()).nullable().optional().default(null),
    diagnostics: z
      .object({
        solver: z.string().min(1),
        solveTimeMs: z.number().min(0),
      })
      .strict(),
    errors: z
      .array(
        z
          .object({
            code: z.string(),
            message: z.string(),
          })
          .strict(),
      )
      .optional()
      .default([]),
  })
  .strict();
