import { z } from "zod";
import { LOCALES } from "../config/taxonomy.js";

export const updateMeSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100).optional(),
    phone: z.string().trim().max(30).nullable().optional(),
    preferredLocale: z.enum(LOCALES).optional(),
  })
  .strict();
