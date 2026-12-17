import type { ProvenanceType, SupportedCurrency } from "@/api/contracts";

/**
 * Typed Multi-Channel SSE Protocol (§5.1)
 * Stream endpoint: POST /api/v1/sessions/{id}/stream
 */

export interface StageUpdatePayload {
  step: string;
  status: "pending" | "running" | "completed" | "error";
  label_en: string;
  label_ar: string;
}

export interface ProfilePatchPayload {
  facts_updated: Array<{
    key: string;
    value: number | string;
    currency?: SupportedCurrency;
    type: ProvenanceType;
  }>;
}

export interface EngineResultPayload {
  net_margin_per_order: number;
  breakeven_cpa: number;
  scenarios: {
    pessimistic: number;
    base: number;
    optimistic: number;
  };
}

export interface OrResultPayload {
  status: "OPTIMAL" | "INFEASIBLE" | "RELAXED";
  objective_uplift_pct: number;
  allocations: Array<{
    channel: string;
    current: number;
    optimal: number;
  }>;
  binding_constraint: string;
}

export interface TextDeltaPayload {
  delta: string;
}

export interface TrustVerifiedPayload {
  verified_numbers: number;
  unverified_numbers: number;
  badges_attached: boolean;
}

export interface StreamDonePayload {
  message_id: string;
  latency_ms: number;
  report_ready: boolean;
}

export type TypedSSEEvent =
  | { event: "stage.update"; data: StageUpdatePayload }
  | { event: "profile.patch"; data: ProfilePatchPayload }
  | { event: "engine.result"; data: EngineResultPayload }
  | { event: "or.result"; data: OrResultPayload }
  | { event: "text.delta"; data: TextDeltaPayload }
  | { event: "trust.verified"; data: TrustVerifiedPayload }
  | { event: "stream.done"; data: StreamDonePayload };
