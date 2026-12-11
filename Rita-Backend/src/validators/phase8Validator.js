import { z } from "zod";
import { CURRENCIES, FACT_UNITS, LOCALES } from "../config/taxonomy.js";

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const DECIMAL_STR = /^-?\d+(?:\.\d+)?$/;
const CANONICAL_KEY = /^[a-z][a-z0-9_]{1,63}$/;

const bilingualSchema = z
  .object({
    en: z.string().trim().max(1000).optional().default(""),
    ar: z.string().trim().max(1000).optional().default(""),
  })
  .strict()
  .refine((v) => Boolean(v.en || v.ar), "Provide at least en or ar");

export const createActionPlanSchema = z
  .object({
    activate: z.boolean().optional().default(false),
    sourceComputationIds: z
      .array(z.string().regex(OBJECT_ID))
      .max(20)
      .optional(),
    conversationId: z.string().regex(OBJECT_ID).nullable().optional(),
    steps: z
      .array(
        z
          .object({
            stepId: z.string().trim().min(1).max(64),
            order: z.number().int().min(1).max(3),
            title: bilingualSchema,
            description: z
              .object({
                en: z.string().trim().max(1000).optional().default(""),
                ar: z.string().trim().max(1000).optional().default(""),
              })
              .strict()
              .optional(),
            playbookId: z.string().trim().max(100).nullable().optional(),
            playbookVersion: z.number().int().min(1).nullable().optional(),
            successMetricKey: z
              .string()
              .regex(CANONICAL_KEY)
              .nullable()
              .optional(),
            baselineValue: z.string().regex(DECIMAL_STR).nullable().optional(),
            targetValue: z.string().regex(DECIMAL_STR).nullable().optional(),
          })
          .strict(),
      )
      .min(1)
      .max(3),
  })
  .strict();

export const updatePlanStepSchema = z
  .object({
    status: z.enum(["todo", "in_progress", "done", "skipped"]),
  })
  .strict();

export const createCheckInSchema = z
  .object({
    planId: z.string().regex(OBJECT_ID, "Invalid planId"),
    forDate: z.string().datetime({ offset: true }).optional(),
    reportedMetrics: z
      .array(
        z
          .object({
            factKey: z.string().regex(CANONICAL_KEY),
            actual: z.string().regex(DECIMAL_STR),
            expected: z.string().regex(DECIMAL_STR).nullable().optional(),
            unit: z.enum(FACT_UNITS).optional(),
            currency: z.enum(CURRENCIES).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(30),
    stepUpdates: z
      .array(
        z
          .object({
            stepId: z.string().trim().min(1).max(64),
            status: z.enum(["todo", "in_progress", "done", "skipped"]),
          })
          .strict(),
      )
      .max(3)
      .optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .strict();

export const createDecisionSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    decision: z.string().trim().min(2).max(4000),
    rationale: z.string().trim().max(4000).optional(),
    linkedComputationId: z.string().regex(OBJECT_ID).nullable().optional(),
    linkedMessageId: z.string().regex(OBJECT_ID).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
    decidedAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const exportReportSchema = z
  .object({
    format: z.enum(["pdf", "docx"]),
    locale: z.enum(LOCALES).optional(),
    includedComputationIds: z.array(z.string().regex(OBJECT_ID)).min(1).max(20),
    includedPlanId: z.string().regex(OBJECT_ID).nullable().optional(),
    requireReview: z.boolean().optional().default(false),
    reviewPriority: z.enum(["normal", "high"]).optional(),
  })
  .strict();

export const createShareLinkSchema = z
  .object({
    expiresInDays: z.number().int().min(1).max(30).optional().default(7),
  })
  .strict();

export const resolveReviewSchema = z
  .object({
    decision: z.enum(["approved", "rejected"]),
    notes: z.string().trim().max(2000).optional(),
    reason: z.string().trim().min(5, "Audit reason is required").max(500),
  })
  .strict();
