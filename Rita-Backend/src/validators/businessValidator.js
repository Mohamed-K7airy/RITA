import { z } from "zod";
import {
  BOTTLENECKS,
  BUSINESS_NICHES,
  BUSINESS_STAGES,
  CURRENCIES,
  LOCALES,
} from "../config/taxonomy.js";

export const createBusinessSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    niche: z.enum(BUSINESS_NICHES),
    country: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, "country must be ISO-3166 alpha-2")
      .optional(),
    baseCurrency: z.enum(CURRENCIES).optional(),
    locale: z.enum(LOCALES).optional(),
    stage: z.enum(BUSINESS_STAGES).nullable().optional(),
    bottleneck: z.enum(BOTTLENECKS).nullable().optional(),
    channelsUsed: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  })
  .strict();

export const updateBusinessSchema = createBusinessSchema.partial().strict();
