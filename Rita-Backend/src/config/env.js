import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({ quiet: true });

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  TRUST_PROXY: z
    .union([z.literal("true"), z.literal("false"), z.coerce.number().int().min(0)])
    .default(0)
    .transform((val) => {
      if (val === "true") return true;
      if (val === "false") return false;
      return val;
    }),

  MONGO_URL: z.string().min(1, "MONGO_URL is required"),
  REDIS_URL: z.string().optional().default(""),

  JWT_ACCESS_SECRET: z
    .string()
    .min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
  JWT_ACCESS_EXPIRES_IN: z.string().min(1).default("15m"),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),

  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  LOGIN_LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),

  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000")
    .transform((val) =>
      val
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  APP_BASE_URL: z.string().url().default("http://localhost:3000"),
  CSRF_CLIENT_HEADER: z.string().min(1).default("X-Rita-Client"),
  CSRF_CLIENT_VALUE: z.string().min(1).default("web"),

  DEFAULT_TIMEZONE: z.string().min(1).default("Africa/Cairo"),
  DEFAULT_WEEK_STARTS_ON: z.coerce.number().int().min(0).max(6).default(6),

  RETENTION_AUDIT_DAYS: z.coerce.number().int().min(1).default(365),
  RETENTION_TEMP_FILE_DAYS: z.coerce.number().int().min(1).default(30),
  RETENTION_EXPORT_FILE_DAYS: z.coerce.number().int().min(1).default(7),
  RETENTION_NOTIFICATION_DAYS: z.coerce.number().int().min(1).default(90),
  RETENTION_JOB_DAYS: z.coerce.number().int().min(1).default(90),

  // External Optimization Service Bridge (Python OR owned by teammate)
  OR_SERVICE_URL: z.string().optional().default(""),
  OR_SERVICE_TOKEN: z.string().optional().default(""),
  OR_HMAC_SECRET: z.string().optional().default(""),
  OR_TIMEOUT_MS: z.coerce.number().int().min(500).max(60000).default(5000),

  // AI Gateway & Trust Policy (Q1 & Q3)
  LLM_PROVIDER: z
    .enum(["mock", "openai", "anthropic", "gemini", "groq"])
    .default("mock"),
  LLM_MODEL: z.string().optional().default("mock-rita-v1"),
  OPENAI_API_KEY: z.string().optional().default(""),
  ANTHROPIC_API_KEY: z.string().optional().default(""),
  GEMINI_API_KEY: z.string().optional().default(""),
  GROQ_API_KEY: z.string().optional().default(""),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(30000),
  TRUST_MAX_REPAIRS: z.coerce.number().int().min(0).max(2).default(1),

  // Storage (Cloudinary in prod, memory/local fallback in dev/test)
  STORAGE_PROVIDER: z.enum(["memory", "cloudinary"]).default("memory"),
  CLOUDINARY_CLOUD_NAME: z.string().optional().default(""),
  CLOUDINARY_API_KEY: z.string().optional().default(""),
  CLOUDINARY_API_SECRET: z.string().optional().default(""),

  // Optional external integrations (Phase 9)
  GOOGLE_PLACES_API_KEY: z.string().optional().default(""),
  PAYMENT_DEFAULT_PROVIDER: z.enum(["paymob", "manual"]).optional(),
  PAYMENT_WEBHOOK_SECRET: z.string().optional().default(""),

  // Paymob Payment Gateway (Unified Intention API + HMAC-SHA512 Webhooks)
  PAYMOB_BASE_URL: z.string().url().default("https://accept.paymob.com"),
  PAYMOB_API_KEY: z.string().optional().default(""),
  PAYMOB_SECRET_KEY: z.string().optional().default(""),
  PAYMOB_PUBLIC_KEY: z.string().optional().default(""),
  PAYMOB_INTEGRATION_ID: z.string().optional().default(""),
  PAYMOB_HMAC_SECRET: z.string().optional().default(""),
  PAYMOB_REDIRECTION_URL: z.string().optional().default(""),
  PAYMOB_NOTIFICATION_URL: z.string().optional().default(""),

  EMAIL_ADAPTER: z.enum(["noop", "mock"]).default("noop"),
});

export const parseEnv = (source = process.env) => {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const formatted = result.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  if (result.data.NODE_ENV === "production" && result.data.LLM_PROVIDER === "mock") {
    throw new Error(
      "Invalid environment configuration: LLM_PROVIDER=mock is forbidden in production",
    );
  }
  return Object.freeze(result.data);
};

export const env = parseEnv(process.env);
export const isProd = () => env.NODE_ENV === "production";
export const isTest = () => env.NODE_ENV === "test";

export default env;
