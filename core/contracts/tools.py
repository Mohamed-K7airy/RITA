"""Orchestrator ToolResult, PipelineStage, RetryPolicy & ReportPayload contracts.

Owner: يوسف مصطفى (`core/orchestrator`).
Every tool invoked inside the 6-stage StateGraph (`intake`, `diagnostic`, `compute`,
`optimize`, `plan`, `report`) returns a standardized `ToolResult[T]` envelope with
deterministic status, retry metadata, latency, and provenance.
"""

from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum
from typing import Any
from uuid import uuid4

from pydantic import BaseModel, Field

from core.contracts.common import Currency, Locale, ProvenanceType
from core.contracts.facts import BusinessProfileSnapshot
from core.contracts.financial import FinancialComputeResult
from core.contracts.game_theory import (
    CompetitivePricingResult,
    MultiFollowerStackelbergResult,
)
from core.contracts.optimization import OptimizationResult
from core.contracts.playbooks_and_trust import Playbook, TrustVerificationReport
from core.contracts.research import ResearchBundle


class PipelineStage(StrEnum):
    """Fixed 6-stage execution order of Rita's LangGraph StateGraph."""

    INTAKE = "intake"
    DIAGNOSTIC = "diagnostic"
    COMPUTE = "compute"
    OPTIMIZE = "optimize"
    PLAN = "plan"
    REPORT = "report"


PIPELINE_EXECUTION_ORDER: tuple[PipelineStage, ...] = (
    PipelineStage.INTAKE,
    PipelineStage.DIAGNOSTIC,
    PipelineStage.COMPUTE,
    PipelineStage.OPTIMIZE,
    PipelineStage.PLAN,
    PipelineStage.REPORT,
)


class ToolStatus(StrEnum):
    """Standardized execution status returned by every tool wrapper."""

    OK = "ok"
    MISSING_INPUTS = "missing_inputs"
    RETRYABLE_ERROR = "retryable_error"
    FATAL_ERROR = "fatal_error"
    SKIPPED = "skipped"


class RetryPolicy(BaseModel):
    """Declarative failure-handling and retry policy per orchestrator tool."""

    max_attempts: int = Field(default=2, ge=1, le=5)
    initial_delay_ms: int = Field(default=25, ge=0, le=5000)
    backoff_multiplier: float = Field(default=2.0, ge=1.0, le=5.0)
    timeout_ms: int = Field(default=2000, ge=50, le=30000)
    degrade_on_failure: bool = Field(
        default=False,
        description="If True, pipeline may proceed with degraded output instead of aborting.",
    )


class ToolResult[T](BaseModel):
    """Unified ToolResult contract enforced for every tool in `core/orchestrator`."""

    tool_name: str = Field(min_length=1)
    stage: PipelineStage
    status: ToolStatus
    data: T | None = None
    missing_facts: list[str] = Field(default_factory=list)
    error_code: str | None = None
    error_message: str | None = None
    attempts: int = Field(default=1, ge=1)
    latency_ms: float = Field(default=0.0, ge=0.0)
    provenance_type: ProvenanceType | None = None
    degraded: bool = False

    @property
    def is_ok(self) -> bool:
        return self.status == ToolStatus.OK

    def audit_entry(self) -> dict[str, Any]:
        """Compact JSON-safe trace item recorded in `ReportPayload.tool_trace`."""
        return {
            "tool_name": self.tool_name,
            "stage": self.stage.value,
            "status": self.status.value,
            "attempts": self.attempts,
            "latency_ms": round(self.latency_ms, 3),
            "degraded": self.degraded,
            "error_code": self.error_code,
        }


def _new_report_id() -> str:
    return f"rpt_{uuid4().hex[:8]}"


class ReportPayload(BaseModel):
    """Verified structured report payload emitted by the `report` stage of the StateGraph.

    Directly consumable by `core/reports` (PDF + Word `.docx`) and `apps/api`.
    """

    report_id: str = Field(default_factory=_new_report_id)
    business_id: str = Field(min_length=1)
    session_id: str = Field(min_length=1)
    locale: Locale
    currency: Currency
    generated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    profile_snapshot: BusinessProfileSnapshot
    financial_result: FinancialComputeResult | None = None
    or_result: OptimizationResult | None = None
    game_result: CompetitivePricingResult | None = None
    coordination_result: MultiFollowerStackelbergResult | None = None
    selected_playbooks: list[Playbook] = Field(default_factory=list)
    research_bundle: ResearchBundle | None = None
    executive_summary: str
    trust_report: TrustVerificationReport
    tool_trace: list[dict[str, Any]] = Field(default_factory=list)
