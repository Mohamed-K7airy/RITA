"""Base contracts for Autonomous Rita Agent Tools (`core/orchestrator/agent/tools/base.py`).

Every tool exposed to the LLM (`gpt-oss-120b` or fallback):
  1. Defines a strict Pydantic `args_schema` inheriting from `AgentToolArgs`
     (forcing a mandatory `reason` field explaining WHY the LLM picked this tool).
  2. Declares clear `when_to_use` and `when_not_to_use` guidance for accurate tool selection.
  3. Returns a compact `AgentToolOutput` (summary + slot references + SSE side-effect events)
     so tool outputs stay concise and never bloat the LLM context window.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Literal

from pydantic import BaseModel, Field

from core.contracts.common import Locale
from core.contracts.events import StreamEvent
from core.contracts.facts import BusinessProfileSnapshot
from core.contracts.protocols import (
    DataAnalyzerProtocol,
    DiagnosticExtractorProtocol,
    FinancialEngineProtocol,
    PlaybookSelectorProtocol,
    ProfileRepositoryProtocol,
    ResearcherProtocol,
)
from core.optimization.registry import OptimizationRegistry
from core.orchestrator.agent.memory import AgentMemory
from core.orchestrator.agent.slots import NumberSlotRegistry


class AgentToolArgs(BaseModel):
    """Base Pydantic schema enforcing an explicit justification on every tool call."""

    reason: str = Field(
        min_length=3,
        description=(
            "Short, clear justification for WHY you chose this tool right now and "
            "what specific question or decision it will answer."
        ),
    )


class AgentToolOutput(BaseModel):
    """Compact structured output fed back to the LLM + side-effect metadata."""

    ok: bool = True
    status: Literal["ok", "missing_inputs", "blocked", "error", "terminal"] = "ok"
    summary: dict[str, Any] = Field(default_factory=dict)
    missing_facts: list[str] = Field(default_factory=list)
    error_message: str | None = None
    escalate_reasoning: bool = False
    is_terminal: bool = False
    terminal_response: str | None = None
    emitted_events: list[StreamEvent] = Field(default_factory=list)

    def to_llm_json(self) -> str:
        """Compact JSON string injected into the `tool` role message."""
        import json

        payload: dict[str, Any] = {"ok": self.ok, "status": self.status}
        if self.summary:
            payload["data"] = self.summary
        if self.missing_facts:
            payload["missing_facts"] = self.missing_facts
        if self.error_message:
            payload["error"] = self.error_message
        return json.dumps(payload, ensure_ascii=False)


@dataclass
class ToolExecutionContext:
    """Mutable per-turn runtime context passed to every agent tool."""

    session_id: str
    locale: Locale
    user_message: str
    sanitized_message: str
    profile: BusinessProfileSnapshot
    memory: AgentMemory
    slots: NumberSlotRegistry
    profile_repo: ProfileRepositoryProtocol
    extractor: DiagnosticExtractorProtocol
    financial_engine: FinancialEngineProtocol
    or_registry: OptimizationRegistry
    playbook_selector: PlaybookSelectorProtocol
    researcher: ResearcherProtocol
    data_analyzer: DataAnalyzerProtocol | None = None
    uploaded_file_bytes: bytes | None = None
    uploaded_filename: str | None = None
    background_task_spawner: Callable[[Any], None] | None = None
    profile_changed: bool = False
    extra_tool_trace: list[dict[str, Any]] = field(default_factory=list)


class BaseAgentTool(ABC):
    """Abstract base class for every native tool exposed to Rita's autonomous Agent."""

    name: str
    description: str
    when_to_use: str
    when_not_to_use: str
    args_schema: type[AgentToolArgs]
    is_terminal: bool = False

    def openai_tool_definition(self) -> dict[str, Any]:
        """Generate an OpenAI / LiteLLM `tools` function schema with clear selection guidance."""
        raw_schema = self.args_schema.model_json_schema()
        # Clean top-level Pydantic metadata that bloats tool schemas unnecessarily
        raw_schema.pop("title", None)
        full_description = (
            f"{self.description}\n"
            f"USE WHEN: {self.when_to_use}\n"
            f"DO NOT USE WHEN: {self.when_not_to_use}"
        )
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": full_description,
                "parameters": raw_schema,
            },
        }

    def validate_args(self, raw_args: dict[str, Any]) -> AgentToolArgs:
        """Strictly validate LLM-provided arguments against `args_schema`."""
        return self.args_schema.model_validate(raw_args)

    @abstractmethod
    async def execute(
        self,
        args: Any,
        ctx: ToolExecutionContext,
    ) -> AgentToolOutput:
        """Run the tool deterministically and return a compact `AgentToolOutput`."""
        ...
