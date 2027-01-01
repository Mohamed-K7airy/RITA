"""Scoped Specialist Agent Runner (`core/orchestrator/multi_agent/specialist.py`).

Executes a single specialist agent (Diagnostic, Data Analyst, OR Strategist,
Competitor Strategist, or Research & Playbook) inside a bounded autonomous tool-calling
loop using ONLY its approved tool subset while sharing the turn's `ToolExecutionContext`
(Living Business Profile, `AgentMemory`, `NumberSlotRegistry`, and live SSE event stream).
"""

from __future__ import annotations

import asyncio
import json
import time
from collections.abc import Callable
from typing import Any

from core.contracts.agent import AgentMessage, LLMToolResponse, ReasoningEffort, ToolCallSpec
from core.contracts.events import AgentStepData, AgentStepEvent, StreamEvent
from core.contracts.protocols import AgentLLMProtocol
from core.orchestrator.agent.guardrails import AgentGuardrails, GuardrailConfig, ValidatedToolCall
from core.orchestrator.agent.registry import AgentToolRegistry
from core.orchestrator.agent.tools.base import AgentToolOutput, ToolExecutionContext
from core.orchestrator.multi_agent.handoff import AgentDelegationRequest, AgentDelegationResult
from core.orchestrator.multi_agent.specs import SpecialistSpec


class SpecialistAgentRunner:
    """Runs one domain specialist with scoped tools and shared verified number slots."""

    def __init__(
        self,
        *,
        spec: SpecialistSpec,
        llm: AgentLLMProtocol,
        base_tool_registry: AgentToolRegistry,
    ) -> None:
        self.spec = spec
        self.llm = llm
        self.tool_registry = base_tool_registry.subset(spec.allowed_tools)

    def _build_messages(
        self,
        req: AgentDelegationRequest,
        ctx: ToolExecutionContext,
    ) -> list[dict[str, Any]]:
        context_payload = ctx.memory.compact_context_dict(ctx.profile)
        context_payload["active_locale"] = ctx.locale.value
        context_payload["delegation_reason"] = req.reason
        if ctx.uploaded_filename:
            context_payload["uploaded_file_attached"] = ctx.uploaded_filename

        return [
            {"role": "system", "content": self.spec.system_prompt},
            {
                "role": "system",
                "content": (
                    "SPECIALIST_CONTEXT_JSON:\n"
                    + json.dumps(context_payload, ensure_ascii=False)
                ),
            },
            {
                "role": "user",
                "content": (
                    f"Supervisor Task: {req.task}\n"
                    f"Original User Message: {ctx.sanitized_message}"
                ),
            },
        ]

    async def run(
        self,
        *,
        request: AgentDelegationRequest,
        ctx: ToolExecutionContext,
        emit_event: Callable[[StreamEvent], None],
        tool_trace: list[dict[str, Any]],
        step_counter: Callable[[], int],
        initial_effort: ReasoningEffort | None = None,
    ) -> AgentDelegationResult:
        """Run the specialist's bounded tool loop and return a compact briefing."""
        t_start = time.perf_counter()
        effort = initial_effort or self.spec.default_reasoning_effort
        guardrails = AgentGuardrails(
            registry=self.tool_registry,
            config=GuardrailConfig(
                max_steps=self.spec.max_steps,
                soft_time_limit_s=18.0,
                default_reasoning_effort=effort,
            ),
        )

        slots_before = set(ctx.slots.all_slots().keys())
        messages = self._build_messages(request, ctx)
        tools_schema = self.tool_registry.openai_tools_schema(
            has_uploaded_file=(ctx.uploaded_file_bytes is not None)
        )

        tools_called: list[str] = []
        missing_facts: list[str] = []
        suggested_questions: list[dict[str, str]] = []
        escalate_reasoning = False
        steps_taken = 0
        p_tok = c_tok = cached_tok = reason_tok = 0
        briefing = ""
        last_status: str = "ok"
        last_error: str | None = None

        while True:
            steps_taken += 1
            exhausted, budget_reason = guardrails.is_budget_exhausted(steps_taken - 1)
            active_tools: list[dict[str, Any]] | None = tools_schema
            if exhausted and budget_reason:
                active_tools = None
                messages.append(
                    {
                        "role": "system",
                        "content": (
                            f"Budget reached ({budget_reason}). Summarize your findings now "
                            "for the Supervisor using ONLY verified [[slot_id]] placeholders."
                        ),
                    }
                )

            try:
                response: LLMToolResponse = await self.llm.chat_with_tools(
                    messages=messages,
                    tools=active_tools,
                    reasoning_effort=guardrails.current_effort,
                    locale=ctx.locale,
                )
            except Exception as exc:
                elapsed_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
                return AgentDelegationResult(
                    agent_role=self.spec.role,
                    ok=False,
                    status="error",
                    error_message=f"{type(exc).__name__}: {exc}",
                    tools_called=tools_called,
                    steps_taken=steps_taken,
                    latency_ms=elapsed_ms,
                    prompt_tokens=p_tok,
                    completion_tokens=c_tok,
                    cached_tokens=cached_tok,
                    reasoning_tokens=reason_tok,
                )

            p_tok += response.prompt_tokens
            c_tok += response.completion_tokens
            cached_tok += response.cached_tokens
            reason_tok += response.reasoning_tokens

            if response.has_tool_calls:
                messages.append(
                    AgentMessage(
                        role="assistant",
                        content=response.content,
                        tool_calls=response.tool_calls,
                    ).to_openai_dict()
                )
                batch_outputs = await self._execute_batch(
                    tool_calls=response.tool_calls,
                    guardrails=guardrails,
                    ctx=ctx,
                    emit_event=emit_event,
                    tool_trace=tool_trace,
                    step_counter=step_counter,
                )
                for tc, out in batch_outputs:
                    tools_called.append(tc.name)
                    if out.escalate_reasoning:
                        escalate_reasoning = True
                    if out.missing_facts:
                        for mf in out.missing_facts:
                            if mf not in missing_facts:
                                missing_facts.append(mf)
                    s_qs = out.summary.get("suggested_questions") or out.summary.get(
                        "follow_up_questions"
                    )
                    if isinstance(s_qs, list):
                        for q in s_qs:
                            if isinstance(q, dict) and q not in suggested_questions:
                                suggested_questions.append(q)
                    if out.status in {"missing_inputs", "blocked", "error"}:
                        last_status = out.status
                        if out.error_message:
                            last_error = out.error_message
                    elif out.status == "ok":
                        last_status = "ok"
                        last_error = None
                    messages.append(
                        AgentMessage(
                            role="tool",
                            content=out.to_llm_json(),
                            tool_call_id=tc.id,
                            name=tc.name,
                        ).to_openai_dict()
                    )
                continue

            briefing = response.content.strip()
            break

        new_slots = sorted(set(ctx.slots.all_slots().keys()) - slots_before)
        elapsed_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
        final_status: str = (
            "missing_inputs"
            if (missing_facts or suggested_questions) and last_status == "missing_inputs"
            else ("blocked" if last_status == "blocked" and not briefing else "ok")
        )
        return AgentDelegationResult(
            agent_role=self.spec.role,
            ok=(final_status == "ok"),
            status=final_status,  # type: ignore[arg-type]
            briefing=briefing,
            tools_called=tools_called,
            missing_facts=missing_facts,
            suggested_questions=suggested_questions,
            registered_slots=new_slots,
            escalate_reasoning=escalate_reasoning or guardrails.peak_effort == "high",
            error_message=last_error if final_status != "ok" else None,
            steps_taken=steps_taken,
            latency_ms=elapsed_ms,
            prompt_tokens=p_tok,
            completion_tokens=c_tok,
            cached_tokens=cached_tok,
            reasoning_tokens=reason_tok,
        )

    async def _execute_batch(
        self,
        *,
        tool_calls: list[ToolCallSpec],
        guardrails: AgentGuardrails,
        ctx: ToolExecutionContext,
        emit_event: Callable[[StreamEvent], None],
        tool_trace: list[dict[str, Any]],
        step_counter: Callable[[], int],
    ) -> list[tuple[ToolCallSpec, AgentToolOutput]]:
        step_idx = step_counter()
        validated: list[ValidatedToolCall] = [
            guardrails.validate_call(tc) for tc in tool_calls
        ]

        for v in validated:
            if v.is_executable:
                emit_event(
                    AgentStepEvent(
                        data=AgentStepData(
                            step_index=step_idx,
                            tool=v.call.name,
                            reason=v.reason,
                            status="running",
                            reasoning_effort=guardrails.current_effort,
                            agent_role=self.spec.role.value,
                        )
                    )
                )

        async def _run_one(v: ValidatedToolCall) -> tuple[ToolCallSpec, AgentToolOutput, float]:
            t0 = time.perf_counter()
            if v.blocked_output is not None:
                return v.call, v.blocked_output, 0.0
            if v.cached_output is not None:
                return v.call, v.cached_output, 0.0
            assert v.tool is not None and v.parsed_args is not None
            try:
                out = await v.tool.execute(v.parsed_args, ctx)
            except Exception as exc:
                out = AgentToolOutput(
                    ok=False,
                    status="error",
                    error_message=f"{type(exc).__name__}: {exc}",
                )
            return v.call, out, round((time.perf_counter() - t0) * 1000.0, 2)

        mutating_names = {"save_business_facts", "analyze_sales_file"}
        mutating = [v for v in validated if v.call.name in mutating_names]
        concurrent = [v for v in validated if v.call.name not in mutating_names]

        raw_results: dict[str, tuple[ToolCallSpec, AgentToolOutput, float]] = {}
        for v in mutating:
            tc, out, ms = await _run_one(v)
            raw_results[tc.id] = (tc, out, ms)
            if out.ok:
                guardrails.invalidate_turn_cache()

        if concurrent:
            gathered = await asyncio.gather(*(_run_one(v) for v in concurrent))
            for tc, out, ms in gathered:
                raw_results[tc.id] = (tc, out, ms)

        ordered: list[tuple[ToolCallSpec, AgentToolOutput]] = []
        for v in validated:
            tc, out, ms = raw_results[v.call.id]
            guardrails.record_execution(tc, out)
            for ev in out.emitted_events:
                emit_event(ev)
            step_status: str = (
                "blocked"
                if out.status == "blocked"
                else ("failed" if out.status == "error" else "completed")
            )
            emit_event(
                AgentStepEvent(
                    data=AgentStepData(
                        step_index=step_idx,
                        tool=tc.name,
                        reason=v.reason or str(tc.arguments.get("reason", "")),
                        status=step_status,  # type: ignore[arg-type]
                        reasoning_effort=guardrails.current_effort,
                        latency_ms=ms,
                        agent_role=self.spec.role.value,
                    )
                )
            )
            tool_trace.append(
                {
                    "step_index": step_idx,
                    "agent_role": self.spec.role.value,
                    "tool_name": tc.name,
                    "reason": v.reason or str(tc.arguments.get("reason", "")),
                    "status": out.status,
                    "latency_ms": ms,
                    "reasoning_effort": guardrails.current_effort,
                    "error_message": out.error_message,
                }
            )
            ordered.append((tc, out))

        return ordered
