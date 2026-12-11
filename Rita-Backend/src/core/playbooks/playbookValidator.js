import { JSON_SCHEMA, load as loadYaml } from "js-yaml";
import { z } from "zod";
import {
  BUSINESS_NICHES,
  PLAYBOOK_EVIDENCE_STATUSES,
} from "../../config/taxonomy.js";

const localeBlockSchema = z.object({
  title: z.string().trim().min(2).max(200),
  why: z.string().trim().min(5).max(1000),
  steps: z.array(z.string().trim().min(2).max(400)).min(1).max(10),
});

export const playbookYamlSchema = z.object({
  playbookId: z
    .string()
    .trim()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Invalid playbookId"),
  version: z.number().int().min(1),
  niche: z.array(z.enum(BUSINESS_NICHES)).min(1),
  when: z
    .object({
      stage: z.array(z.string().trim().min(1)).default([]),
      bottleneck: z.array(z.string().trim().min(1)).default([]),
      channels: z.array(z.string().trim().min(1)).default([]),
    })
    .default({ stage: [], bottleneck: [], channels: [] }),
  requiredFacts: z.array(z.string().trim().min(1)).default([]),
  linkedOrModel: z.string().trim().min(1).nullable().optional().default(null),
  locales: z.object({
    en: localeBlockSchema,
    ar: localeBlockSchema,
  }),
  successMetric: z.string().trim().min(2).max(120),
  evidenceStatus: z.enum(PLAYBOOK_EVIDENCE_STATUSES).default("experimental"),
  isActive: z.boolean().default(true),
});

export const validatePlaybookData = (raw) => {
  const result = playbookYamlSchema.safeParse(raw);
  if (!result.success) {
    const details = result.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid playbook definition: ${details}`);
  }
  return result.data;
};

export const parsePlaybookYaml = (yamlText) => {
  const loaded = loadYaml(yamlText, { schema: JSON_SCHEMA });
  return validatePlaybookData(loaded);
};
