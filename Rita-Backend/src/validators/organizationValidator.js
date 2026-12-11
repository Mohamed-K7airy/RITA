import { z } from "zod";
import { CURRENCIES, LOCALES } from "../config/taxonomy.js";
import { isValidTimezone } from "../utils/timezone.js";

const objectIdSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, "Invalid ObjectId format");

export const updateOrganizationSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    countryCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, "countryCode must be ISO-3166 alpha-2")
      .optional(),
    defaultCurrency: z.enum(CURRENCIES).optional(),
    defaultLocale: z.enum(LOCALES).optional(),
    timezone: z
      .string()
      .refine(isValidTimezone, "Invalid IANA timezone")
      .optional(),
    weekStartsOn: z.number().int().min(0).max(6).optional(),
  })
  .strict();

export const transferOwnershipSchema = z
  .object({
    targetUserId: objectIdSchema,
  })
  .strict();
