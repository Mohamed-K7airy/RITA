import { z } from "zod";
import { CURRENCIES } from "../config/taxonomy.js";
import { ENGINE_MODELS } from "../core/engine/index.js";
import { OR_MODEL_VALUES } from "../core/orBridge/contractSchemas.js";

const DECIMAL_STR = /^\d+(?:\.\d+)?$/;
const SIGNED_DECIMAL_STR = /^-?\d+(?:\.\d+)?$/;
const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const nonNegDecimal = z
  .string()
  .trim()
  .regex(DECIMAL_STR, "Must be a non-negative decimal string");

const signedDecimal = z
  .string()
  .trim()
  .regex(SIGNED_DECIMAL_STR, "Must be a valid decimal string");

const scenarioDeltaSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    aovDeltaPct: signedDecimal.optional(),
    cogsDeltaPct: signedDecimal.optional(),
    returnRateDeltaPct: signedDecimal.optional(),
    cacDeltaPct: signedDecimal.optional(),
    fixedCostsDeltaPct: signedDecimal.optional(),
  })
  .strict();

const unitEconomicsInputsSchema = z
  .object({
    avgOrderValue: nonNegDecimal,
    cogsPerOrder: nonNegDecimal,
    shippingCostPerOrder: nonNegDecimal,
    returnShippingCostPerOrder: nonNegDecimal.optional(),
    returnRate: nonNegDecimal,
    paymentFeeRate: nonNegDecimal.optional(),
    cac: nonNegDecimal.optional(),
    monthlyOrders: nonNegDecimal,
    monthlyFixedCosts: nonNegDecimal,
    returnRecoveryRate: nonNegDecimal.optional(),
    currency: z.enum(CURRENCIES).optional(),
    scenarios: z.array(scenarioDeltaSchema).max(10).optional(),
  })
  .strict();

const cashflowRunwayInputsSchema = z
  .object({
    availableCash: nonNegDecimal,
    monthlyRevenue: nonNegDecimal,
    monthlyVariableCosts: nonNegDecimal.optional(),
    monthlyFixedCosts: nonNegDecimal,
    inventoryReorderCash: nonNegDecimal.optional(),
    currency: z.enum(CURRENCIES).optional(),
  })
  .strict();

export const computationIdParamsSchema = z.object({
  businessId: z.string().regex(OBJECT_ID_REGEX, "Invalid businessId"),
  id: z.string().regex(OBJECT_ID_REGEX, "Invalid computation id"),
});

export const runEngineSchema = z.discriminatedUnion("model", [
  z
    .object({
      model: z.literal(ENGINE_MODELS.UNIT_ECONOMICS_SCENARIOS),
      inputs: unitEconomicsInputsSchema,
      useCache: z.boolean().optional(),
      persistDerivedFacts: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      model: z.literal(ENGINE_MODELS.CASHFLOW_RUNWAY),
      inputs: cashflowRunwayInputsSchema,
      useCache: z.boolean().optional(),
      persistDerivedFacts: z.boolean().optional(),
    })
    .strict(),
]);

export const runOptimizeSchema = z
  .object({
    model: z.enum(OR_MODEL_VALUES),
    overrides: z.record(z.unknown()).optional(),
    options: z
      .object({
        timeLimitMs: z.number().int().min(100).max(30000).optional(),
        returnShadowPrices: z.boolean().optional(),
        relaxIfInfeasible: z.boolean().optional(),
      })
      .strict()
      .optional(),
    useCache: z.boolean().optional(),
    persistDerivedFacts: z.boolean().optional(),
  })
  .strict();
