"""Typed Multi-Agent Handoff & Delegation Contracts (`handoff.py`).

Defines:
  - `AgentDelegationRequest` / `AgentDelegationResult`: structured handoff envelopes
    between the Supervisor and each specialist agent.
  - `CriticVerdict`: output of the Critic Agent reflection + deterministic Trust Gate.
  - `DelegateToAgentTool`: native OpenAI/LiteLLM tool exposed to the Supervisor so it can
    dispatch one or multiple specialist agents in parallel with explicit `reason`.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Literal

from pydantic import BaseModel, Field

from core.contracts.agent import ReasoningEffort
from core.orchestrator.agent.tools.base import (
    AgentToolArgs,
    AgentToolOutput,
    BaseAgentTool,
    ToolExecutionContext,
)
from core.orchestrator.multi_agent.specs import AgentRole

if TYPE_CHECKING:
    from collections.abc import Awaitable, Callable

DelegatableRoleLiteral = Literal[
    "diagnostic",
    "data_analyst",
    "or_strategist",
    "competitor_strategist",
    "research_playbook",
]


class AgentDelegationRequest(BaseModel):
    """Structured task assignment dispatched by the Supervisor to a specialist."""

    target_agent: AgentRole
    task: str = Field(min_length=3)
    reason: str = Field(min_length=3)
    focus_context: dict[str, Any] = Field(default_factory=dict)


class AgentDelegationResult(BaseModel):
    """Structured briefing returned by a specialist agent back to the Supervisor."""

    agent_role: AgentRole
    ok: bool = True
    status: Literal["ok", "missing_inputs", "blocked", "error"] = "ok"
    briefing: str = ""
    tools_called: list[str] = Field(default_factory=list)
    missing_facts: list[str] = Field(default_factory=list)
    suggested_questions: list[dict[str, str]] = Field(default_factory=list)
    registered_slots: list[str] = Field(default_factory=list)
    escalate_reasoning: bool = False
    error_message: str | None = None
    steps_taken: int = 0
    latency_ms: float = 0.0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    cached_tokens: int = 0
    reasoning_tokens: int = 0


class CriticVerdict(BaseModel):
    """Output of the Critic Agent (deterministic Trust Gate + optional LLM review)."""

    approved: bool
    deterministic_passed: bool
    llm_reviewed: bool = False
    issues: list[str] = Field(default_factory=list)
    feedback: str = ""
    prompt_tokens: int = 0
    completion_tokens: int = 0
    cached_tokens: int = 0
    reasoning_tokens: int = 0


class MultiAgentTraceEntry(BaseModel):
    """Audit record of one agent's participation in a multi-agent turn."""

    agent_role: str
    step_index: int
    task: str
    status: str
    tools_called: list[str] = Field(default_factory=list)
    reasoning_effort: ReasoningEffort = "medium"
    latency_ms: float = 0.0


class DelegateToAgentArgs(AgentToolArgs):
    agent: DelegatableRoleLiteral = Field(
        description=(
            "Specialist agent to delegate to: `diagnostic`, `data_analyst`, "
            "`or_strategist`, `competitor_strategist`, or `research_playbook`."
        )
    )
    task: str = Field(
        min_length=5,
        description=(
            "Exact, self-contained task instruction for the specialist agent "
            "(include any user-provided numbers or competitor prices relevant to the task)."
        ),
    )


class DelegateToAgentTool(BaseAgentTool):
    """Supervisor tool that hands off a sub-task to one of Rita's specialist agents."""

    name = "delegate_to_agent"
    description = (
        "Delegate a specialized sub-task to one of Rita's domain specialist agents: "
        "`diagnostic` (save facts / check readiness), `data_analyst` (unit economics / Excel), "
        "`or_strategist` (LP/MILP optimization / what-if), `competitor_strategist` "
        "(Stackelberg & Bertrand-Nash game-theory pricing), or `research_playbook` "
        "(playbooks / cached market research). Multiple calls in one turn run in parallel "
        "after any profile-mutating calls finish."
    )
    when_to_use = (
        "Whenever the user's request requires saving facts, computing financials, solving OR "
        "models, simulating competitor pricing reactions, or selecting playbooks/research."
    )
    when_not_to_use = (
        "For simple greetings, thanks, or pure conceptual questions you can answer directly."
    )
    args_schema = DelegateToAgentArgs

    def __init__(
        self,
        dispatcher: Callable[
            [AgentDelegationRequest, ToolExecutionContext],
            Awaitable[AgentDelegationResult],
        ],
    ) -> None:
        self._dispatcher = dispatcher

    async def execute(
        self,
        args: DelegateToAgentArgs,
        ctx: ToolExecutionContext,
    ) -> AgentToolOutput:
        req = AgentDelegationRequest(
            target_agent=AgentRole(args.agent),
            task=args.task,
            reason=args.reason,
        )
        res = await self._dispatcher(req, ctx)
        summary: dict[str, Any] = {
            "agent": res.agent_role.value,
            "briefing": res.briefing,
            "tools_called": res.tools_called,
            "registered_slots": res.registered_slots[:30],
        }
        if res.suggested_questions:
            summary["suggested_questions"] = res.suggested_questions
        return AgentToolOutput(
            ok=res.ok,
            status=res.status,
            summary=summary,
            missing_facts=res.missing_facts,
            error_message=res.error_message,
            escalate_reasoning=res.escalate_reasoning,
        )
