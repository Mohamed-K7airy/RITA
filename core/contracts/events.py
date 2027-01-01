"""Typed Multi-Channel SSE Streaming Event Contracts (`core/contracts/events.py`).

Owner: يوسف مصطفى (`core/orchestrator`), coordinated with `apps/api` and `apps/web`.
Full protocol specification lives in `docs/specs/sse_protocol.md`.
"""

from __future__ import annotations

import json
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field

from core.contracts.common import Currency, ProvenanceType


class _BaseStreamEvent(BaseModel):
    """Base mixin offering canonical SSE wire serialization."""

    event: str

    def to_sse(self, event_id: str | None = None) -> str:
        """Serialize into standard Server-Sent Events wire format (with optional Last-Event-ID)."""
        payload = self.model_dump(mode="json")
        event_name = payload["event"]
        data_json = json.dumps(payload["data"], ensure_ascii=False)
        prefix = f"id: {event_id}\n" if event_id else ""
        return f"{prefix}event: {event_name}\ndata: {data_json}\n\n"


class StageUpdateData(BaseModel):
    step: Literal["intake", "diagnostic", "compute", "optimize", "plan", "report"]
    status: Literal["running", "completed", "skipped", "failed"]
    label_en: str
    label_ar: str


class StageUpdateEvent(_BaseStreamEvent):
    event: Literal["stage.update"] = "stage.update"
    data: StageUpdateData


class AgentStepData(BaseModel):
    """Live agent reasoning & tool-selection step emitted during autonomous turns."""

    step_index: int = Field(ge=1)
    tool: str = Field(min_length=1)
    reason: str = ""
    status: Literal["running", "completed", "blocked", "failed"]
    reasoning_effort: Literal["low", "medium", "high"] = "medium"
    latency_ms: float = Field(default=0.0, ge=0.0)
    agent_role: str = Field(default="rita", min_length=1)


class AgentStepEvent(_BaseStreamEvent):
    event: Literal["agent.step"] = "agent.step"
    data: AgentStepData


class ProfileFactPatchItem(BaseModel):
    key: str
    value: float | int | str
    currency: Currency | None = None
    type: ProvenanceType
    version: int = 1


class ProfilePatchData(BaseModel):
    facts_updated: list[ProfileFactPatchItem]


class ProfilePatchEvent(_BaseStreamEvent):
    event: Literal["profile.patch"] = "profile.patch"
    data: ProfilePatchData


class EngineResultData(BaseModel):
    net_margin_per_order: float
    breakeven_cpa: float
    breakeven_roas: float
    monthly_net_profit: float
    scenarios: dict[str, float]


class EngineResultEvent(_BaseStreamEvent):
    event: Literal["engine.result"] = "engine.result"
    data: EngineResultData


class ORAllocationEventItem(BaseModel):
    channel: str
    current: float
    optimal: float


class ORResultData(BaseModel):
    model_name: str
    status: str
    objective_uplift_pct: float
    baseline_objective: float
    optimal_objective: float
    allocations: list[ORAllocationEventItem] = Field(default_factory=list)
    binding_constraint: str | None = None
    shadow_prices: list[dict[str, Any]] = Field(default_factory=list)
    relaxation_summary: dict[str, Any] | None = None


class ORResultEvent(_BaseStreamEvent):
    event: Literal["or.result"] = "or.result"
    data: ORResultData


class PlanPlaybookSummary(BaseModel):
    playbook_id: str
    title: str
    evidence_status: str
    steps: list[str]


class PlanReadyData(BaseModel):
    playbooks: list[PlanPlaybookSummary] = Field(default_factory=list)
    missing_required_facts: list[str] = Field(default_factory=list)
    research_bundle_id: str | None = None


class PlanReadyEvent(_BaseStreamEvent):
    event: Literal["plan.ready"] = "plan.ready"
    data: PlanReadyData


class TextDeltaData(BaseModel):
    delta: str


class TextDeltaEvent(_BaseStreamEvent):
    event: Literal["text.delta"] = "text.delta"
    data: TextDeltaData


class TrustVerifiedData(BaseModel):
    verified_numbers: int
    unverified_numbers: int
    badges_attached: bool
    passed: bool
    critic_passed: bool = True


class TrustVerifiedEvent(_BaseStreamEvent):
    event: Literal["trust.verified"] = "trust.verified"
    data: TrustVerifiedData


class ReportReadyData(BaseModel):
    report_id: str
    locale: str
    export_formats: list[str] = Field(default_factory=lambda: ["pdf", "docx"])


class ReportReadyEvent(_BaseStreamEvent):
    event: Literal["report.ready"] = "report.ready"
    data: ReportReadyData


class StreamDoneData(BaseModel):
    message_id: str
    latency_ms: int
    report_ready: bool


class StreamDoneEvent(_BaseStreamEvent):
    event: Literal["stream.done"] = "stream.done"
    data: StreamDoneData


class StreamErrorData(BaseModel):
    code: str
    stage: str
    retryable: bool = False
    message_en: str
    message_ar: str


class StreamErrorEvent(_BaseStreamEvent):
    event: Literal["stream.error"] = "stream.error"
    data: StreamErrorData


StreamEvent = Annotated[
    StageUpdateEvent
    | AgentStepEvent
    | ProfilePatchEvent
    | EngineResultEvent
    | ORResultEvent
    | PlanReadyEvent
    | TextDeltaEvent
    | TrustVerifiedEvent
    | ReportReadyEvent
    | StreamDoneEvent
    | StreamErrorEvent,
    Field(discriminator="event"),
]
