import type { ProvenanceType, SupportedCurrency } from "@/api/types";

export type ChatMode = "fast" | "deep_or" | "diagnostic";

export type PipelineStageStep =
  | "intake"
  | "diagnostic"
  | "compute"
  | "optimize"
  | "plan"
  | "report";

export type PipelineStageStatus = "running" | "completed" | "skipped" | "failed";

export interface StreamStageItem {
  step: PipelineStageStep | string;
  status: PipelineStageStatus;
  labelEn: string;
  labelAr: string;
  latencyMs?: number;
}

/** Full canonical 11-event SSE contract aligned 1:1 with core/contracts/events.py */
export type TypedSSEEvent =
  | {
      event: "stage.update";
      data: {
        step: PipelineStageStep;
        status: PipelineStageStatus;
        label_en: string;
        label_ar: string;
      };
    }
  | {
      event: "agent.step";
      data: {
        step_index: number;
        tool: string;
        reason: string;
        status: "running" | "completed" | "blocked" | "failed";
        reasoning_effort: "low" | "medium" | "high";
        latency_ms: number;
        agent_role?: string;
      };
    }
  | {
      event: "profile.patch";
      data: {
        facts_updated: Array<{
          key: string;
          value: number | string;
          currency?: SupportedCurrency | null;
          type: ProvenanceType;
          version?: number;
        }>;
      };
    }
  | {
      event: "engine.result";
      data: {
        net_margin_per_order: number;
        breakeven_cpa: number;
        breakeven_roas?: number;
        monthly_net_profit?: number;
        scenarios: Record<string, number>;
      };
    }
  | {
      event: "or.result";
      data: {
        model_name?: string;
        status: string;
        objective_uplift_pct: number;
        baseline_objective?: number;
        optimal_objective?: number;
        allocations: Array<{ channel: string; current: number; optimal: number }>;
        binding_constraint: string | null;
        shadow_prices?: Array<Record<string, unknown>>;
        relaxation_summary?: Record<string, unknown> | null;
      };
    }
  | {
      event: "plan.ready";
      data: {
        playbooks: Array<{
          playbook_id: string;
          title: string;
          evidence_status: string;
          steps: string[];
        }>;
        missing_required_facts: string[];
        research_bundle_id?: string | null;
      };
    }
  | { event: "text.delta"; data: { delta: string } }
  | {
      event: "trust.verified";
      data: {
        verified_numbers: number;
        unverified_numbers: number;
        badges_attached: boolean;
        passed?: boolean;
        critic_passed?: boolean;
      };
    }
  | {
      event: "report.ready";
      data: {
        report_id: string;
        locale: string;
        export_formats: string[];
      };
    }
  | {
      event: "stream.error";
      data: {
        code: string;
        stage: string;
        retryable: boolean;
        message_en: string;
        message_ar: string;
      };
    }
  | {
      event: "stream.done";
      data: {
        message_id: string;
        latency_ms: number;
        report_ready: boolean;
      };
    };
