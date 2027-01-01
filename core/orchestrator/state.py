"""Typed state definition for Rita's 6-Stage LangGraph Orchestrator."""

from __future__ import annotations

from enum import StrEnum
from typing import Any, TypedDict

from core.contracts.agent import ReasoningEffort
from core.contracts.common import Locale
from core.contracts.events import StreamEvent
from core.contracts.facts import BusinessProfileSnapshot, Fact
from core.contracts.financial import FinancialComputeResult
from core.contracts.game_theory import (
    CompetitivePricingResult,
    MultiFollowerStackelbergResult,
)
from core.contracts.optimization import BudgetAllocationRequest, OptimizationResult
from core.contracts.playbooks_and_trust import (
    Playbook,
    PlaybookSelectionResult,
    TrustVerificationReport,
)
from core.contracts.research import ResearchBundle
from core.contracts.tools import ReportPayload
from core.orchestrator.agent.memory import AgentMemory


class OrchestratorIntent(StrEnum):
    """Routing decision after `diagnostic` stage."""

    DIAGNOSTIC_NEEDED = "diagnostic_needed"
    FULL_PIPELINE = "full_pipeline"


class RitaGraphState(TypedDict, total=False):
    """LangGraph StateGraph schema shared across the 6 fixed pipeline stages:

    `intake` -> `diagnostic` -> `compute` -> `optimize` -> `plan` -> `report`.
    """

    session_id: str
    business_id: str
    user_message: str
    sanitized_message: str
    locale: Locale
    profile: BusinessProfileSnapshot
    explicit_or_request: BudgetAllocationRequest | None
    intent: str
    extracted_facts: list[Fact]
    missing_facts: list[str]
    financial_result: FinancialComputeResult | None
    or_request: BudgetAllocationRequest | None
    or_result: OptimizationResult | None
    game_result: CompetitivePricingResult | None
    coordination_result: MultiFollowerStackelbergResult | None
    playbook_selection: PlaybookSelectionResult | None
    selected_playbooks: list[Playbook]
    research_bundle: ResearchBundle | None
    draft_response: str
    final_response: str
    trust_report: TrustVerificationReport | None
    report_payload: ReportPayload | None
    tool_trace: list[dict[str, Any]]
    events: list[StreamEvent]
    retry_count: int
    trust_feedback: str | None
    fatal_error: str | None
    # Autonomous / Multi-Agent fields
    agent_memory: AgentMemory
    uploaded_file_bytes: bytes | None
    uploaded_filename: str | None
    steps_taken: int
    reasoning_effort_peak: ReasoningEffort
    total_prompt_tokens: int
    total_completion_tokens: int
    total_cached_tokens: int
    total_reasoning_tokens: int
    used_fallback: bool
    agent_trace: list[dict[str, Any]]
    agents_invoked: list[str]
