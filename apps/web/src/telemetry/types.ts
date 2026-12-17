import type {
  OrModelId,
  ReportFormat,
  SupportedLocale,
} from "@/api/contracts";

/**
 * Strictly typed, PII-free product funnel events (Rita Tech Doc §2 Principle 7, S3-12, B-04).
 * Free-form user text, business names, financial figures, emails, and phone numbers
 * are intentionally excluded from these payloads.
 */
export type TelemetryEvent =
  | {
      name: "onboarding_completed";
      properties: { target_tab: string; locale: SupportedLocale };
    }
  | {
      name: "diagnostic_completed";
      properties: { locale: SupportedLocale };
    }
  | {
      name: "stream_started";
      properties: { locale: SupportedLocale; has_attachment: boolean };
    }
  | {
      name: "stream_aborted";
      properties: { locale: SupportedLocale };
    }
  | {
      name: "stream_completed";
      properties: { locale: SupportedLocale; report_ready: boolean };
    }
  | {
      name: "or_model_changed";
      properties: { model_id: OrModelId; locale: SupportedLocale };
    }
  | {
      name: "or_optimal_applied";
      properties: { model_id: OrModelId; locale: SupportedLocale };
    }
  | {
      name: "report_exported";
      properties: { format: ReportFormat; locale: SupportedLocale };
    }
  | {
      name: "weekly_checkin_logged";
      properties: { locale: SupportedLocale };
    }
  | {
      name: "response_rated";
      properties: { rating: "helpful" | "not_helpful"; locale: SupportedLocale };
    }
  | {
      name: "beta_feedback_submitted";
      properties: { area: string; rating: number; locale: SupportedLocale };
    }
  | {
      name: "boundary_error";
      properties: { category: "chunk_error" | "render_error" };
    };
