import { z } from "zod";
import { CURRENCIES, LOCALES } from "../config/taxonomy.js";
import { isValidTimezone } from "../utils/timezone.js";

const objectIdSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, "Invalid ObjectId format");

export const registerSchema = z.object({
  email: z.string().trim().email("Valid email is required").max(254),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password must be at most 128 characters"),
  fullName: z.string().trim().min(2).max(100),
  organizationName: z.string().trim().min(2).max(120),
  preferredLocale: z.enum(LOCALES).optional(),
  defaultCurrency: z.enum(CURRENCIES).optional(),
  timezone: z
    .string()
    .refine(isValidTimezone, "Invalid IANA timezone")
    .optional(),
  weekStartsOn: z.number().int().min(0).max(6).optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email("Valid email is required").max(254),
  password: z.string().min(1, "Password is required").max(128),
});

export const logoutSchema = z
  .object({
    allSessions: z.boolean().optional(),
  })
  .optional()
  .default({});

export const switchOrgSchema = z.object({
  organizationId: objectIdSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required").max(128),
  newPassword: z
    .string()
    .min(8, "New password must be at least 8 characters")
    .max(128, "New password must be at most 128 characters"),
});
