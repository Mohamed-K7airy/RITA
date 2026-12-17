"""Agent Execution Guardrails & Adaptive Reasoning Controller (`guardrails.py`).

Code does NOT make decisions for the LLM — it ONLY guards execution:
  1. Validates tool existence, JSON parsing, and Pydantic args (including mandatory `reason`).
  2. Detects redundant identical tool calls within the same turn and returns cached results.
  3. Enforces loop step & soft latency budgets to prevent runaway token burn.
  4. Escalates `reasoning_effort` (`medium` -> `high`) on genuine difficulty signals
     (`think_deeper`, infeasible OR targets, negative margins, conflicting facts, trust retries).
"""

from __future__ import annotations

import json
import time
from dataclasses import dataclass, field
from typing import Any

from pydantic import ValidationError

from core.contracts.agent import ReasoningEffort, ToolCallSpec
from core.orchestrator.agent.registry import AgentToolRegistry
from core.orchestrator.agent.tools.base import AgentToolArgs, AgentToolOutput, BaseAgentTool


@dataclass(frozen=True)
class GuardrailConfig:
    """Bounded operational guardrails for a single autonomous agent turn."""

    max_steps: int = 8
    soft_time_limit_s: float = 25.0
    max_trust_retries: int = 1
    default_reasoning_effort: ReasoningEffort = "medium"


@dataclass
class ValidatedToolCall:
    """Result of passing a raw LLM `ToolCallSpec` through code guardrails."""

    call: ToolCallSpec
    tool: BaseAgentTool | None = None
    parsed_args: AgentToolArgs | None = None
    reason: str = ""
    blocked_output: AgentToolOutput | None = None
    cached_output: AgentToolOutput | None = None

    @property
    def is_executable(self) -> bool:
        return (
            self.tool is not None
            and self.parsed_args is not None
            and self.blocked_output is None
            and self.cached_output is None
        )


@dataclass
class AgentGuardrails:
    """Per-turn stateful guardrail monitor."""

    registry: AgentToolRegistry
    config: GuardrailConfig = field(default_factory=GuardrailConfig)
    started_at: float = field(default_factory=time.perf_counter)
    current_effort: ReasoningEffort = "medium"
    peak_effort: ReasoningEffort = "medium"
    _call_cache: dict[str, AgentToolOutput] = field(default_factory=dict)

    def __post_init__(self) -> None:
        self.current_effort = self.config.default_reasoning_effort
        self.peak_effort = self.config.default_reasoning_effort

    @staticmethod
    def _fingerprint(tool_name: str, args: dict[str, Any]) -> str:
        """Canonical fingerprint excluding the free-text `reason` field."""
        stripped = {k: v for k, v in args.items() if k != "reason"}
        return f"{tool_name}::{json.dumps(stripped, sort_keys=True, ensure_ascii=False)}"

    def invalidate_turn_cache(self) -> None:
        """Clear in-turn duplicate cache after profile facts mutate."""
        self._call_cache.clear()

    def is_budget_exhausted(self, step_index: int) -> tuple[bool, str | None]:
        """Return `(exhausted, reason)` when step limit or soft time budget is reached."""
        if step_index >= self.config.max_steps:
            return True, f"Reached maximum agent step budget ({self.config.max_steps} steps)."
        elapsed = time.perf_counter() - self.started_at
        if elapsed >= self.config.soft_time_limit_s:
            return True, f"Reached soft latency budget ({self.config.soft_time_limit_s:.1f}s)."
        return False, None

    def escalate_reasoning(self, level: ReasoningEffort = "high") -> None:
        """Upgrade `reasoning_effort` for subsequent LLM reasoning steps."""
        order = {"low": 0, "medium": 1, "high": 2}
        self.current_effort = level
        if order[level] > order[self.peak_effort]:
            self.peak_effort = level

    def validate_call(self, call: ToolCallSpec) -> ValidatedToolCall:
        """Validate tool existence, JSON arguments, Pydantic schema, and duplicate calls."""
        tool = self.registry.get(call.name)
        if tool is None:
            return ValidatedToolCall(
                call=call,
                blocked_output=AgentToolOutput(
                    ok=False,
                    status="blocked",
                    error_message=(
                        f"Unknown tool '{call.name}'. Available tools: "
                        + ", ".join(self.registry.names())
                    ),
                ),
            )

        if call.arguments.get("_parse_error"):
            return ValidatedToolCall(
                call=call,
                tool=tool,
                blocked_output=AgentToolOutput(
                    ok=False,
                    status="blocked",
                    error_message=(
                        "Malformed JSON in tool arguments. Re-emit valid JSON matching the schema."
                    ),
                ),
            )

        try:
            parsed = tool.validate_args(call.arguments)
        except ValidationError as exc:
            first_err = exc.errors()[0]
            loc = ".".join(str(x) for x in first_err.get("loc", ()))
            msg = first_err.get("msg", str(exc))
            return ValidatedToolCall(
                call=call,
                tool=tool,
                blocked_output=AgentToolOutput(
                    ok=False,
                    status="blocked",
                    error_message=f"Invalid arguments for `{call.name}` ({loc}): {msg}",
                ),
            )

        fp = self._fingerprint(call.name, call.arguments)
        if fp in self._call_cache and call.name not in {"think_deeper", "ask_user"}:
            prev = self._call_cache[fp]
            nudged = prev.model_copy(
                update={
                    "summary": {
                        **prev.summary,
                        "_guardrail_notice": (
                            "Identical tool call already executed in this turn with unchanged "
                            "facts; returning cached result. Synthesize your answer or call a "
                            "different tool."
                        ),
                    },
                    "emitted_events": [],
                }
            )
            return ValidatedToolCall(
                call=call,
                tool=tool,
                parsed_args=parsed,
                reason=parsed.reason,
                cached_output=nudged,
            )

        return ValidatedToolCall(
            call=call,
            tool=tool,
            parsed_args=parsed,
            reason=parsed.reason,
        )

    def record_execution(self, call: ToolCallSpec, output: AgentToolOutput) -> None:
        """Cache successful idempotent tool result & check for reasoning escalation."""
        if output.ok and call.name not in {"save_business_facts", "analyze_sales_file", "ask_user"}:
            fp = self._fingerprint(call.name, call.arguments)
            self._call_cache[fp] = output
        if output.escalate_reasoning:
            self.escalate_reasoning("high")
