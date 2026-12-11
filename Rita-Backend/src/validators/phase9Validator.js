import { z } from "zod";
import { CURRENCIES, DATA_REQUEST_TYPES } from "../config/taxonomy.js";
import { PLAN_CODES } from "../models/modelSubscription.js";

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const NON_NEG_DECIMAL = /^\d+(?:\.\d+)?$/;

export const recordMarketSignalSchema = z
  .object({
    source: z.enum(["google_places", "google_trends", "manual"]),
    query: z.string().trim().min(2).max(200),
    geo: z
      .object({
        type: z.literal("Point").default("Point"),
        coordinates: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
      })
      .strict()
      .optional(),
    competitors: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(160),
            placeId: z.string().trim().nullable().optional(),
            priceLevel: z.number().int().min(0).max(4).nullable().optional(),
            rating: z.number().min(0).max(5).nullable().optional(),
            reviewCount: z.number().int().min(0).optional(),
          })
          .strict(),
      )
      .max(50)
      .optional(),
    trendSeries: z.record(z.unknown()).nullable().optional(),
  })
  .strict();

export const createCheckoutSchema = z
  .object({
    planCode: z.enum(PLAN_CODES),
    provider: z.enum(["paymob", "manual"]).optional(),
    currency: z.enum(CURRENCIES).optional(),
    redirectionUrl: z.string().url().optional(),
    billingData: z
      .object({
        firstName: z.string().trim().min(1).max(60).optional(),
        lastName: z.string().trim().min(1).max(60).optional(),
        email: z.string().trim().email().max(254).optional(),
        phoneNumber: z.string().trim().min(7).max(25).optional(),
        city: z.string().trim().min(1).max(80).optional(),
        country: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z]{2}$/)
          .optional(),
        street: z.string().trim().max(120).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const manualPaymentSchema = z
  .object({
    organizationId: z.string().regex(OBJECT_ID, "Invalid organizationId"),
    planCode: z.enum(PLAN_CODES),
    amount: z.string().regex(NON_NEG_DECIMAL, "Invalid amount"),
    currency: z.enum(CURRENCIES),
    reference: z.string().trim().min(3).max(120),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

export const createDataRequestSchema = z
  .object({
    type: z.enum(DATA_REQUEST_TYPES),
    scope: z.enum(["organization", "business", "user_data"]),
    targetBusinessId: z.string().regex(OBJECT_ID).nullable().optional(),
  })
  .strict();

export const confirmDataDeletionSchema = z
  .object({
    confirmationToken: z.string().trim().min(16).max(256),
  })
  .strict();

export const adminOrgStatusSchema = z
  .object({
    status: z.enum(["active", "suspended"]),
    reason: z.string().trim().min(5, "Audit reason is required").max(500),
  })
  .strict();

export const breakGlassSchema = z
  .object({
    organizationId: z.string().regex(OBJECT_ID, "Invalid organizationId"),
    reason: z.string().trim().min(10, "Detailed break-glass reason is required").max(500),
    durationMinutes: z.number().int().min(1).max(60),
  })
  .strict();
