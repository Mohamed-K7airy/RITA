"""Autonomous Native Tool-Calling Agent Loop (`core/orchestrator/agent/loop.py`).

Drives Rita's conversational, decision-making core using `AgentLLMProtocol`
(`gpt-oss-120b` by default via Groq/Cerebras/LiteLLM):
  - The LLM decides on every step whether to reply directly, ask the user,
    invoke one or more tools in parallel (with mandatory `reason`), or call `think_deeper`.
  - Code guardrails validate arguments, prevent duplicate calls, cap steps/time,
    and escalate `reasoning_effort` on genuine difficulty signals.
  - Number slots (`[[slot_id]]`) resolve live during token streaming, backed by
    `TrustVerifierProtocol` + 1 high-reasoning retry + deterministic fallback.
"""

from __future__ import annotations

import asyncio
import contextlib
import time
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass, field
from typing import Any
from uuid import uuid4

from core.contracts.agent import AgentMessage, LLMToolResponse, ReasoningEffort, ToolCallSpec
from core.contracts.common import Locale
from core.contracts.events import (
    AgentStepData,
    AgentStepEvent,
    ReportReadyData,
    ReportReadyEvent,
    StreamDoneData,
    StreamDoneEvent,
    StreamErrorData,
    StreamErrorEvent,
    StreamEvent,
    TextDeltaData,
    TextDeltaEvent,
    TrustVerifiedData,
    TrustVerifiedEvent,
)
from core.contracts.facts import BusinessProfileSnapshot
from core.contracts.financial import FinancialComputeResult
from core.contracts.game_theory import (
    CompetitivePricingResult,
    MultiFollowerStackelbergResult,
)
from core.contracts.optimization import OptimizationResult
from core.contracts.playbooks_and_trust import (
    Playbook,
    PlaybookSelectionResult,
    TrustVerificationReport,
)
from core.contracts.protocols import (
    AgentLLMProtocol,
    DataAnalyzerProtocol,
    DiagnosticExtractorProtocol,
    FinancialEngineProtocol,
    PlaybookSelectorProtocol,
    ProfileRepositoryProtocol,
    ResearcherProtocol,
    TrustVerifierProtocol,
)
from core.contracts.research import ResearchBundle
from core.contracts.tools import ReportPayload
from core.optimization.registry import OptimizationRegistry
from core.orchestrator.adapters import detect_locale
from core.orchestrator.agent.guardrails import AgentGuardrails, GuardrailConfig, ValidatedToolCall
from core.orchestrator.agent.memory import AgentMemory
from core.orchestrator.agent.prompts import (
    build_trust_correction_instruction,
    build_turn_messages,
    build_wrap_up_instruction,
)
from core.orchestrator.agent.registry import AgentToolRegistry
from core.orchestrator.agent.slots import NumberSlotRegistry, SlotStreamRenderer
from core.orchestrator.agent.tools.base import AgentToolOutput, ToolExecutionContext
from core.orchestrator.prompts import render_grounded_or_summary


@dataclass
class AgentTurnResult:
    """Complete typed result returned by `AutonomousAgentRunner.run_turn`."""

    session_id: str
    locale: Locale
    sanitized_message: str
    final_response: str
    profile: BusinessProfileSnapshot
    memory: AgentMemory
    financial_result: FinancialComputeResult | None = None
    or_result: OptimizationResult | None = None
    game_result: CompetitivePricingResult | None = None
    coordination_result: MultiFollowerStackelbergResult | None = None
    playbook_selection: PlaybookSelectionResult | None = None
    selected_playbooks: list[Playbook] = field(default_factory=list)
    research_bundle: ResearchBundle | None = None
    trust_report: TrustVerificationReport | None = None
    report_payload: ReportPayload | None = None
    tool_trace: list[dict[str, Any]] = field(default_factory=list)
    agent_trace: list[dict[str, Any]] = field(default_factory=list)
    agents_invoked: list[str] = field(default_factory=list)
    events: list[StreamEvent] = field(default_factory=list)
    steps_taken: int = 0
    reasoning_effort_peak: ReasoningEffort = "medium"
    total_prompt_tokens: int = 0
    total_completion_tokens: int = 0
    total_cached_tokens: int = 0
    total_reasoning_tokens: int = 0
    used_fallback: bool = False


class AutonomousAgentRunner:
    """Native tool-calling, adaptive-reasoning Rita Agent engine."""

    def __init__(
        self,
        *,
        llm: AgentLLMProtocol,
        profile_repo: ProfileRepositoryProtocol,
        extractor: DiagnosticExtractorProtocol,
        financial_engine: FinancialEngineProtocol,
        or_registry: OptimizationRegistry,
        playbook_selector: PlaybookSelectorProtocol,
        researcher: ResearcherProtocol,
        trust_verifier: TrustVerifierProtocol,
        data_analyzer: DataAnalyzerProtocol | None = None,
        tool_registry: AgentToolRegistry | None = None,
        guardrail_config: GuardrailConfig | None = None,
        background_task_spawner: Callable[[Any], None] | None = None,
    ) -> None:
        self.llm = llm
        self.profile_repo = profile_repo
        self.extractor = extractor
        self.financial_engine = financial_engine
        self.or_registry = or_registry
        self.playbook_selector = playbook_selector
        self.researcher = researcher
        self.trust_verifier = trust_verifier
        self.data_analyzer = data_analyzer
        self.tool_registry = tool_registry or AgentToolRegistry.build_default(
            or_registry=or_registry,
            include_file_tool=(data_analyzer is not None),
        )
        self.guardrail_config = guardrail_config or GuardrailConfig()
        self.background_task_spawner = background_task_spawner

    async def _hydrate_profile(
        self,
        profile: BusinessProfileSnapshot,
        sanitized_message: str,
        explicit_locale: Locale | None,
    ) -> tuple[BusinessProfileSnapshot, Locale]:
        persisted = await self.profile_repo.get_snapshot(profile.business_id)
        if persisted is not None:
            merged_facts = dict(persisted.facts)
            merged_facts.update(profile.facts)
            profile = persisted.model_copy(
                update={
                    "locale": profile.locale,
                    "currency": profile.currency,
                    "niche": profile.niche,
                    "facts": merged_facts,
                }
            )
        locale = explicit_locale or detect_locale(sanitized_message, fallback=profile.locale)
        profile = profile.model_copy(update={"locale": locale})
        return profile, locale

    async def _execute_tool_batch(
        self,
        *,
        step_index: int,
        tool_calls: list[ToolCallSpec],
        guardrails: AgentGuardrails,
        ctx: ToolExecutionContext,
        emit_event: Callable[[StreamEvent], None],
        tool_trace: list[dict[str, Any]],
    ) -> tuple[list[tuple[ToolCallSpec, AgentToolOutput]], str | None]:
        """Validate and execute one or more LLM tool calls (in parallel when safe)."""
        validated: list[ValidatedToolCall] = [
            guardrails.validate_call(tc) for tc in tool_calls
        ]

        # Emit running `agent.step` events immediately so UI sees tool + reason live
        for v in validated:
            if v.is_executable:
                emit_event(
                    AgentStepEvent(
                        data=AgentStepData(
                            step_index=step_index,
                            tool=v.call.name,
                            reason=v.reason,
                            status="running",
                            reasoning_effort=guardrails.current_effort,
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
            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            return v.call, out, elapsed_ms

        # Profile-mutating calls run sequentially first so downstream parallel tools see fresh facts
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

        # Preserve original LLM tool_call ordering
        ordered_outputs: list[tuple[ToolCallSpec, AgentToolOutput]] = []
        terminal_reply: str | None = None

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
                        step_index=step_index,
                        tool=tc.name,
                        reason=v.reason or str(tc.arguments.get("reason", "")),
                        status=step_status,  # type: ignore[arg-type]
                        reasoning_effort=guardrails.current_effort,
                        latency_ms=ms,
                    )
                )
            )
            tool_trace.append(
                {
                    "step_index": step_index,
                    "tool_name": tc.name,
                    "reason": v.reason or str(tc.arguments.get("reason", "")),
                    "status": out.status,
                    "latency_ms": ms,
                    "reasoning_effort": guardrails.current_effort,
                    "error_message": out.error_message,
                }
            )
            ordered_outputs.append((tc, out))
            if out.is_terminal and out.terminal_response:
                terminal_reply = out.terminal_response

        return ordered_outputs, terminal_reply

    def _build_safe_fallback(
        self,
        *,
        ctx: ToolExecutionContext,
        locale: Locale,
    ) -> str:
        """Deterministic guaranteed-safe fallback if the LLM fails or fails trust twice."""
        if ctx.memory.last_or_result is not None:
            return render_grounded_or_summary(
                locale=locale,
                profile=ctx.profile,
                financial_result=ctx.memory.last_financial_result,
                or_result=ctx.memory.last_or_result,
                playbooks=ctx.memory.last_playbooks,
            )
        if locale == Locale.AR:
            return (
                "حصلت مشكلة مؤقتة في الاتصال بالنموذج الذكي ولم أقم بأي تخمين للأرقام. "
                "ممكن تعيد رسالتك أو تشاركني الأرقام الأساسية لمشروعك وهرد عليك فورًا."
            )
        return (
            "I ran into a temporary issue reaching the reasoning model and refused to guess any "
            "numbers. Please retry your message or share your core business metrics."
        )

    def _verify_response(
        self,
        *,
        rendered_text: str,
        unknown_slots: list[str],
        ctx: ToolExecutionContext,
    ) -> TrustVerificationReport:
        pool = ctx.slots.to_verified_number_pool()
        binding = (
            ctx.memory.last_or_result.binding_constraints
            if ctx.memory.last_or_result is not None
            else []
        )
        report = self.trust_verifier.verify_text(
            response_text=rendered_text,
            verified_number_pool=pool,
            binding_constraints=binding,
        )
        if unknown_slots:
            issues = list(report.critic_issues)
            issues.append(f"Unknown slot placeholders emitted: {', '.join(unknown_slots)}")
            reason_parts = [p for p in (report.rejection_reason, issues[-1]) if p]
            report = report.model_copy(
                update={
                    "passed": False,
                    "critic_passed": False,
                    "critic_issues": issues,
                    "rejection_reason": " | ".join(reason_parts),
                }
            )
        return report

    async def _run_core(
        self,
        *,
        session_id: str,
        user_message: str,
        profile: BusinessProfileSnapshot,
        memory: AgentMemory | None = None,
        locale: Locale | None = None,
        uploaded_file_bytes: bytes | None = None,
        uploaded_filename: str | None = None,
        event_queue: asyncio.Queue[StreamEvent | None] | None = None,
        stream_tokens: bool = False,
    ) -> AgentTurnResult:
        t_start = time.perf_counter()
        sanitized = self.llm.scrub_pii(user_message)
        profile, active_locale = await self._hydrate_profile(profile, sanitized, locale)
        mem = memory.model_copy(deep=True) if memory is not None else AgentMemory()

        slots = NumberSlotRegistry()
        slots.register_profile(profile)
        if mem.last_financial_result is not None:
            slots.register_financial(mem.last_financial_result)
        if mem.last_or_result is not None:
            slots.register_optimization(mem.last_or_result)
        if mem.last_game_result is not None:
            slots.register_game_result(mem.last_game_result)
        if mem.last_coordination_result is not None:
            slots.register_coordination_result(mem.last_coordination_result)
        if mem.last_research_bundle is not None:
            slots.register_research(mem.last_research_bundle)

        ctx = ToolExecutionContext(
            session_id=session_id,
            locale=active_locale,
            user_message=user_message,
            sanitized_message=sanitized,
            profile=profile,
            memory=mem,
            slots=slots,
            profile_repo=self.profile_repo,
            extractor=self.extractor,
            financial_engine=self.financial_engine,
            or_registry=self.or_registry,
            playbook_selector=self.playbook_selector,
            researcher=self.researcher,
            data_analyzer=self.data_analyzer,
            uploaded_file_bytes=uploaded_file_bytes,
            uploaded_filename=uploaded_filename,
            background_task_spawner=self.background_task_spawner,
        )

        guardrails = AgentGuardrails(registry=self.tool_registry, config=self.guardrail_config)
        events: list[StreamEvent] = []
        tool_trace: list[dict[str, Any]] = []

        def _emit(ev: StreamEvent) -> None:
            events.append(ev)
            if event_queue is not None:
                event_queue.put_nowait(ev)

        messages = build_turn_messages(
            profile=ctx.profile,
            memory=ctx.memory,
            sanitized_user_message=sanitized,
            locale=active_locale,
            uploaded_filename=uploaded_filename,
        )
        tools_schema = self.tool_registry.openai_tools_schema(
            has_uploaded_file=(uploaded_file_bytes is not None)
        )

        total_p_tok = total_c_tok = total_cached = total_reason = 0
        steps_taken = 0
        tools_used_names: list[str] = []
        raw_final_text = ""
        rendered_final_text = ""
        unknown_slots: list[str] = []
        used_fallback = False
        already_streamed_text = False
        trust_retries_used = 0
        trust_report: TrustVerificationReport | None = None

        while True:
            steps_taken += 1
            exhausted, budget_reason = guardrails.is_budget_exhausted(steps_taken - 1)
            active_tools: list[dict[str, Any]] | None = tools_schema
            if exhausted and budget_reason:
                active_tools = None
                messages.append(
                    {
                        "role": "system",
                        "content": build_wrap_up_instruction(active_locale, budget_reason),
                    }
                )

            try:
                response: LLMToolResponse | None = None
                stream_renderer = SlotStreamRenderer(ctx.slots)
                streamed_parts: list[str] = []

                if stream_tokens and event_queue is not None:
                    async for chunk in self.llm.stream_chat_with_tools(
                        messages=messages,
                        tools=active_tools,
                        reasoning_effort=guardrails.current_effort,
                        locale=active_locale,
                    ):
                        if chunk.delta:
                            rendered_delta = stream_renderer.feed(chunk.delta)
                            if rendered_delta:
                                streamed_parts.append(rendered_delta)
                                _emit(TextDeltaEvent(data=TextDeltaData(delta=rendered_delta)))
                                already_streamed_text = True
                        if chunk.done and chunk.response is not None:
                            response = chunk.response
                    tail = stream_renderer.flush()
                    if tail:
                        streamed_parts.append(tail)
                        _emit(TextDeltaEvent(data=TextDeltaData(delta=tail)))
                        already_streamed_text = True
                else:
                    response = await self.llm.chat_with_tools(
                        messages=messages,
                        tools=active_tools,
                        reasoning_effort=guardrails.current_effort,
                        locale=active_locale,
                    )

                if response is None:
                    raise RuntimeError("LLM returned empty response.")

                total_p_tok += response.prompt_tokens
                total_c_tok += response.completion_tokens
                total_cached += response.cached_tokens
                total_reason += response.reasoning_tokens

            except Exception as exc:
                _emit(
                    StreamErrorEvent(
                        data=StreamErrorData(
                            code="AGENT_LLM_FAILED",
                            stage="report",
                            retryable=True,
                            message_en=(
                                f"Agent LLM unavailable ({type(exc).__name__}); "
                                "using verified fallback."
                            ),
                            message_ar=(
                                f"تعذّر الاتصال بالنموذج الذكي ({type(exc).__name__})؛ "
                                "تم التحويل للملخص الموثّق."
                            ),
                        )
                    )
                )
                used_fallback = True
                rendered_final_text = self._build_safe_fallback(ctx=ctx, locale=active_locale)
                unknown_slots = []
                break

            if response.has_tool_calls:
                assistant_msg = AgentMessage(
                    role="assistant",
                    content=response.content,
                    tool_calls=response.tool_calls,
                )
                messages.append(assistant_msg.to_openai_dict())

                outputs, terminal_reply = await self._execute_tool_batch(
                    step_index=steps_taken,
                    tool_calls=response.tool_calls,
                    guardrails=guardrails,
                    ctx=ctx,
                    emit_event=_emit,
                    tool_trace=tool_trace,
                )
                for tc, out in outputs:
                    tools_used_names.append(tc.name)
                    messages.append(
                        AgentMessage(
                            role="tool",
                            content=out.to_llm_json(),
                            tool_call_id=tc.id,
                            name=tc.name,
                        ).to_openai_dict()
                    )

                if terminal_reply is not None:
                    raw_final_text = terminal_reply
                    rendered_final_text, unknown_slots = ctx.slots.render_text(raw_final_text)
                    already_streamed_text = False
                    break
                continue

            # Final natural-language response from the LLM
            raw_final_text = response.content.strip()
            if stream_tokens and already_streamed_text and streamed_parts:
                rendered_final_text = "".join(streamed_parts).strip()
                unknown_slots = list(stream_renderer.unknown_slots)
            else:
                rendered_final_text, unknown_slots = ctx.slots.render_text(raw_final_text)

            trust_report = self._verify_response(
                rendered_text=rendered_final_text,
                unknown_slots=unknown_slots,
                ctx=ctx,
            )
            if trust_report.passed and trust_report.critic_passed:
                break

            # Trust verification failed -> escalate to `high` reasoning and allow 1 correction retry
            if trust_retries_used < self.guardrail_config.max_trust_retries:
                trust_retries_used += 1
                guardrails.escalate_reasoning("high")
                messages.append({"role": "assistant", "content": raw_final_text})
                messages.append(
                    {
                        "role": "system",
                        "content": build_trust_correction_instruction(
                            active_locale,
                            trust_report.rejection_reason or "Unverified numeric claim detected.",
                            list(ctx.slots.all_slots().keys()),
                        ),
                    }
                )
                already_streamed_text = False
                continue

            # Still failing after retry -> deterministic guaranteed-safe fallback
            used_fallback = True
            rendered_final_text = self._build_safe_fallback(ctx=ctx, locale=active_locale)
            unknown_slots = []
            break

        # Final trust verification (covers terminal ask_user and deterministic fallback)
        if trust_report is None or used_fallback or not trust_report.passed:
            trust_report = self._verify_response(
                rendered_text=rendered_final_text,
                unknown_slots=unknown_slots,
                ctx=ctx,
            )

        # Emit deltas if text wasn't streamed live (e.g. ask_user, fallback, or retry)
        if event_queue is not None and not already_streamed_text and rendered_final_text:
            chunk_size = 80
            for idx in range(0, len(rendered_final_text), chunk_size):
                _emit(
                    TextDeltaEvent(
                        data=TextDeltaData(delta=rendered_final_text[idx : idx + chunk_size])
                    )
                )

        # Build ReportPayload whenever deterministic financial/OR results were generated or active
        report_payload: ReportPayload | None = None
        if ctx.memory.last_or_result is not None and any(
            t in {"run_optimization", "compute_unit_economics", "compare_scenarios"}
            for t in tools_used_names
        ):
            report_payload = ReportPayload(
                business_id=ctx.profile.business_id,
                session_id=session_id,
                locale=active_locale,
                currency=ctx.profile.currency,
                profile_snapshot=ctx.profile,
                financial_result=ctx.memory.last_financial_result,
                or_result=ctx.memory.last_or_result,
                selected_playbooks=ctx.memory.last_playbooks,
                research_bundle=ctx.memory.last_research_bundle,
                executive_summary=rendered_final_text,
                trust_report=trust_report,
                tool_trace=tool_trace,
            )

        _emit(
            TrustVerifiedEvent(
                data=TrustVerifiedData(
                    verified_numbers=trust_report.verified_numbers,
                    unverified_numbers=trust_report.unverified_numbers,
                    badges_attached=trust_report.badges_attached,
                    passed=trust_report.passed,
                    critic_passed=trust_report.critic_passed,
                )
            )
        )
        if report_payload is not None:
            _emit(
                ReportReadyEvent(
                    data=ReportReadyData(
                        report_id=report_payload.report_id,
                        locale=active_locale.value,
                    )
                )
            )

        # Update bounded conversational memory for the next turn
        ctx.memory.record_turn(
            user_message=sanitized,
            assistant_message=rendered_final_text,
            tools_used=tools_used_names,
        )

        latency_ms = int((time.perf_counter() - t_start) * 1000)
        _emit(
            StreamDoneEvent(
                data=StreamDoneData(
                    message_id=f"msg_{uuid4().hex[:8]}",
                    latency_ms=latency_ms,
                    report_ready=report_payload is not None,
                )
            )
        )

        if event_queue is not None:
            event_queue.put_nowait(None)

        return AgentTurnResult(
            session_id=session_id,
            locale=active_locale,
            sanitized_message=sanitized,
            final_response=rendered_final_text,
            profile=ctx.profile,
            memory=ctx.memory,
            financial_result=ctx.memory.last_financial_result,
            or_result=ctx.memory.last_or_result,
            game_result=ctx.memory.last_game_result,
            coordination_result=ctx.memory.last_coordination_result,
            playbook_selection=ctx.memory.last_playbook_selection,
            selected_playbooks=ctx.memory.last_playbooks,
            research_bundle=ctx.memory.last_research_bundle,
            trust_report=trust_report,
            report_payload=report_payload,
            tool_trace=tool_trace,
            events=events,
            steps_taken=steps_taken,
            reasoning_effort_peak=guardrails.peak_effort,
            total_prompt_tokens=total_p_tok,
            total_completion_tokens=total_c_tok,
            total_cached_tokens=total_cached,
            total_reasoning_tokens=total_reason,
            used_fallback=used_fallback,
        )

    async def run_turn(
        self,
        *,
        session_id: str,
        user_message: str,
        profile: BusinessProfileSnapshot,
        memory: AgentMemory | None = None,
        locale: Locale | None = None,
        uploaded_file_bytes: bytes | None = None,
        uploaded_filename: str | None = None,
    ) -> AgentTurnResult:
        """Execute a complete autonomous agent turn and return `AgentTurnResult`."""
        return await self._run_core(
            session_id=session_id,
            user_message=user_message,
            profile=profile,
            memory=memory,
            locale=locale,
            uploaded_file_bytes=uploaded_file_bytes,
            uploaded_filename=uploaded_filename,
            event_queue=None,
            stream_tokens=False,
        )

    async def stream_turn(
        self,
        *,
        session_id: str,
        user_message: str,
        profile: BusinessProfileSnapshot,
        memory: AgentMemory | None = None,
        locale: Locale | None = None,
        uploaded_file_bytes: bytes | None = None,
        uploaded_filename: str | None = None,
    ) -> AsyncIterator[StreamEvent]:
        """Yield live `StreamEvent` objects (`agent.step`, `or.result`, `text.delta`, etc.)."""
        queue: asyncio.Queue[StreamEvent | None] = asyncio.Queue()

        async def _producer() -> None:
            try:
                await self._run_core(
                    session_id=session_id,
                    user_message=user_message,
                    profile=profile,
                    memory=memory,
                    locale=locale,
                    uploaded_file_bytes=uploaded_file_bytes,
                    uploaded_filename=uploaded_filename,
                    event_queue=queue,
                    stream_tokens=True,
                )
            except Exception as exc:
                queue.put_nowait(
                    StreamErrorEvent(
                        data=StreamErrorData(
                            code="AGENT_INTERNAL_ERROR",
                            stage="report",
                            retryable=False,
                            message_en=str(exc),
                            message_ar=f"حدث خطأ غير متوقع: {exc}",
                        )
                    )
                )
                queue.put_nowait(None)

        task = asyncio.create_task(_producer())
        try:
            while True:
                ev = await queue.get()
                if ev is None:
                    break
                yield ev
        finally:
            if not task.done():
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await task
