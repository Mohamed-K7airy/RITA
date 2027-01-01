"""Supervisor-Led Multi-Agent Orchestrator (`core/orchestrator/multi_agent/supervisor.py`).

Coordinates Rita's 7-agent collaborative team:
  - **Supervisor (`supervisor`)**: Talks directly to the user, handles simple turns in 1
    step, delegates specialized tasks via `delegate_to_agent` (supporting parallel batch
    execution), and synthesizes the final bilingual executive response.
  - **5 Execution Specialists**: `diagnostic`, `data_analyst`, `or_strategist`,
    `competitor_strategist` (Stackelberg & Bertrand-Nash Game Theory), and
    `research_playbook` — each running in a scoped `SpecialistAgentRunner` sharing the
    turn's `ToolExecutionContext`, `AgentMemory`, and `NumberSlotRegistry`.
  - **Critic Agent (`critic`)**: Deterministic numeric + constraint Trust Gate plus an
    optional LLM strategic reflection pass before the response is delivered.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import time
from collections.abc import AsyncIterator, Callable
from typing import Any
from uuid import uuid4

from core.contracts.agent import AgentMessage, LLMToolResponse, ToolCallSpec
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
from core.contracts.playbooks_and_trust import TrustVerificationReport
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
from core.contracts.tools import ReportPayload
from core.optimization.registry import OptimizationRegistry
from core.orchestrator.adapters import detect_locale
from core.orchestrator.agent.guardrails import AgentGuardrails, GuardrailConfig, ValidatedToolCall
from core.orchestrator.agent.loop import AgentTurnResult
from core.orchestrator.agent.memory import AgentMemory
from core.orchestrator.agent.prompts import (
    build_trust_correction_instruction,
    build_wrap_up_instruction,
)
from core.orchestrator.agent.registry import AgentToolRegistry
from core.orchestrator.agent.slots import NumberSlotRegistry, SlotStreamRenderer
from core.orchestrator.agent.tools.base import AgentToolOutput, ToolExecutionContext
from core.orchestrator.agent.tools.game_theory_tools import CoordinateTeamStackelbergTool
from core.orchestrator.agent.tools.meta_tools import AskUserTool, ThinkDeeperTool
from core.orchestrator.multi_agent.critic import CriticAgent
from core.orchestrator.multi_agent.handoff import (
    AgentDelegationRequest,
    AgentDelegationResult,
    DelegateToAgentTool,
)
from core.orchestrator.multi_agent.specialist import SpecialistAgentRunner
from core.orchestrator.multi_agent.specs import (
    DEFAULT_SPECIALIST_SPECS,
    MUTATING_SPECIALIST_ROLES,
    SUPERVISOR_SYSTEM_PROMPT,
    AgentRole,
    SpecialistSpec,
)
from core.orchestrator.prompts import render_grounded_or_summary


class MultiAgentRunner:
    """7-agent Supervisor + Specialists + Critic runner compatible with `RitaOrchestrator`."""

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
        base_tool_registry: AgentToolRegistry | None = None,
        specialist_specs: dict[AgentRole, SpecialistSpec] | None = None,
        specialist_llms: dict[AgentRole, AgentLLMProtocol] | None = None,
        critic_llm: AgentLLMProtocol | None = None,
        enable_llm_critic: bool = True,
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
        self.base_tool_registry = base_tool_registry or AgentToolRegistry.build_default(
            or_registry=or_registry,
            include_file_tool=(data_analyzer is not None),
        )
        self.guardrail_config = guardrail_config or GuardrailConfig()
        self.background_task_spawner = background_task_spawner
        self.enable_llm_critic = enable_llm_critic

        specs = specialist_specs or DEFAULT_SPECIALIST_SPECS
        llm_overrides = specialist_llms or {}
        self.specialists: dict[AgentRole, SpecialistAgentRunner] = {
            role: SpecialistAgentRunner(
                spec=spec,
                llm=llm_overrides.get(role, llm),
                base_tool_registry=self.base_tool_registry,
            )
            for role, spec in specs.items()
        }
        self.critic = CriticAgent(
            trust_verifier=trust_verifier,
            llm=critic_llm or llm,
            enable_llm_review=enable_llm_critic,
        )

    @property
    def roster(self) -> list[str]:
        """Ordered list of all 7 active agent roles."""
        return [
            AgentRole.SUPERVISOR.value,
            *(role.value for role in self.specialists),
            AgentRole.CRITIC.value,
        ]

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

    @staticmethod
    def _build_supervisor_messages(
        *,
        profile: BusinessProfileSnapshot,
        memory: AgentMemory,
        sanitized_user_message: str,
        locale: Locale,
        uploaded_filename: str | None = None,
    ) -> list[dict[str, Any]]:
        messages: list[dict[str, Any]] = [
            {"role": "system", "content": SUPERVISOR_SYSTEM_PROMPT},
        ]
        context_payload = memory.compact_context_dict(profile)
        context_payload["active_locale"] = locale.value
        if uploaded_filename:
            context_payload["uploaded_file_attached"] = uploaded_filename
        messages.append(
            {
                "role": "system",
                "content": (
                    "SESSION_CONTEXT_JSON (do not repeat verbatim; use to route specialists):\n"
                    + json.dumps(context_payload, ensure_ascii=False)
                ),
            }
        )
        for turn in memory.recent_turns:
            messages.append({"role": "user", "content": turn.user})
            messages.append({"role": "assistant", "content": turn.assistant})

        user_content = sanitized_user_message
        if uploaded_filename:
            user_content = f"[Attached sales file: {uploaded_filename}]\n{sanitized_user_message}"
        messages.append({"role": "user", "content": user_content})
        return messages

    def _build_safe_fallback(
        self,
        *,
        ctx: ToolExecutionContext,
        locale: Locale,
    ) -> str:
        if ctx.memory.last_or_result is not None:
            return render_grounded_or_summary(
                locale=locale,
                profile=ctx.profile,
                financial_result=ctx.memory.last_financial_result,
                or_result=ctx.memory.last_or_result,
                playbooks=ctx.memory.last_playbooks,
            )
        if ctx.memory.last_game_result is not None:
            g = ctx.memory.last_game_result
            cur = g.currency.value
            if locale == Locale.AR:
                return (
                    f"بناءً على نموذج ستاكلبرج (Stackelberg) أمام {g.competitor_label}: "
                    f"السعر المقترح هو {g.stackelberg.leader.price:,.2f} {cur} "
                    f"برد متوقع من المنافس عند {g.stackelberg.follower.price:,.2f} {cur}، "
                    f"بربح متوقع {g.stackelberg.leader.profit:,.2f} {cur}."
                )
            return (
                f"Based on the Stackelberg game against {g.competitor_label}: "
                f"recommended leader price is {g.stackelberg.leader.price:,.2f} {cur} "
                f"with expected competitor reply {g.stackelberg.follower.price:,.2f} {cur}, "
                f"yielding {g.stackelberg.leader.profit:,.2f} {cur} profit."
            )
        if ctx.memory.last_coordination_result is not None:
            c = ctx.memory.last_coordination_result
            cur = c.currency.value
            if locale == Locale.AR:
                return (
                    f"بناءً على نموذج ستاكلبرج متعدد التابعين (Backward Induction): "
                    f"السياسة المثلى للقائد هي {c.optimal_leader_policy} "
                    f"بربح شهري منسّق {c.coordinated_monthly_profit:,.2f} {cur} "
                    f"وحد أمان Minimax في أسوأ سيناريو "
                    f"{c.minimax_audit.selected_policy_worst_case_profit:,.2f} {cur}."
                )
            return (
                f"Based on Single-Leader Multi-Follower Stackelberg (Backward Induction): "
                f"optimal leader policy is {c.optimal_leader_policy} with coordinated monthly "
                f"profit {c.coordinated_monthly_profit:,.2f} {cur} and Minimax worst-case floor "
                f"{c.minimax_audit.selected_policy_worst_case_profit:,.2f} {cur}."
            )
        if locale == Locale.AR:
            return (
                "حصلت مشكلة مؤقتة في التنسيق بين الوكلاء ولم أقم بأي تخمين للأرقام. "
                "ممكن تعيد رسالتك أو تشاركني الأرقام الأساسية لمشروعك وهرد عليك فورًا."
            )
        return (
            "I ran into a temporary issue coordinating the specialist team and refused to guess "
            "any numbers. Please retry your message or share your core business metrics."
        )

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

        events: list[StreamEvent] = []
        tool_trace: list[dict[str, Any]] = []
        agent_trace: list[dict[str, Any]] = []
        agents_invoked: list[str] = [AgentRole.SUPERVISOR.value]
        specialists_invoked: list[str] = []
        tools_used_names: list[str] = []

        token_totals = {"prompt": 0, "completion": 0, "cached": 0, "reasoning": 0}
        step_seq = 0

        def _next_step() -> int:
            nonlocal step_seq
            step_seq += 1
            return step_seq

        def _emit(ev: StreamEvent) -> None:
            events.append(ev)
            if event_queue is not None:
                event_queue.put_nowait(ev)

        async def _dispatch_specialist(
            req: AgentDelegationRequest,
            exec_ctx: ToolExecutionContext,
        ) -> AgentDelegationResult:
            runner = self.specialists.get(req.target_agent)
            if runner is None:
                return AgentDelegationResult(
                    agent_role=req.target_agent,
                    ok=False,
                    status="blocked",
                    error_message=f"Specialist '{req.target_agent.value}' is not registered.",
                )

            role_name = req.target_agent.value
            if role_name not in agents_invoked:
                agents_invoked.append(role_name)
            if role_name not in specialists_invoked:
                specialists_invoked.append(role_name)

            res = await runner.run(
                request=req,
                ctx=exec_ctx,
                emit_event=_emit,
                tool_trace=tool_trace,
                step_counter=_next_step,
                initial_effort=guardrails.current_effort,
            )
            token_totals["prompt"] += res.prompt_tokens
            token_totals["completion"] += res.completion_tokens
            token_totals["cached"] += res.cached_tokens
            token_totals["reasoning"] += res.reasoning_tokens
            tools_used_names.extend(res.tools_called)

            agent_trace.append(
                {
                    "agent_role": role_name,
                    "task": req.task,
                    "reason": req.reason,
                    "status": res.status,
                    "tools_called": list(res.tools_called),
                    "steps_taken": res.steps_taken,
                    "latency_ms": res.latency_ms,
                }
            )
            return res

        supervisor_registry = AgentToolRegistry(
            [
                DelegateToAgentTool(dispatcher=_dispatch_specialist),
                CoordinateTeamStackelbergTool(),
                ThinkDeeperTool(),
                AskUserTool(),
            ]
        )
        guardrails = AgentGuardrails(
            registry=supervisor_registry,
            config=self.guardrail_config,
        )

        messages = self._build_supervisor_messages(
            profile=ctx.profile,
            memory=ctx.memory,
            sanitized_user_message=sanitized,
            locale=active_locale,
            uploaded_filename=uploaded_filename,
        )
        supervisor_tools_schema = supervisor_registry.openai_tools_schema()

        supervisor_steps = 0
        raw_final_text = ""
        rendered_final_text = ""
        unknown_slots: list[str] = []
        used_fallback = False
        already_streamed_text = False
        critic_retries_used = 0
        trust_report: TrustVerificationReport | None = None

        while True:
            supervisor_steps += 1
            exhausted, budget_reason = guardrails.is_budget_exhausted(supervisor_steps - 1)
            active_tools: list[dict[str, Any]] | None = supervisor_tools_schema
            if exhausted and budget_reason:
                active_tools = None
                messages.append(
                    {
                        "role": "system",
                        "content": build_wrap_up_instruction(active_locale, budget_reason),
                    }
                )

            # Live-stream directly ONLY when no LLM Critic review is pending (e.g. fast path)
            needs_critic_llm = self.enable_llm_critic and (
                bool(specialists_invoked)
                or ctx.memory.last_coordination_result is not None
            )
            should_live_stream = (
                stream_tokens
                and event_queue is not None
                and not needs_critic_llm
            )

            try:
                response: LLMToolResponse | None = None
                stream_renderer = SlotStreamRenderer(ctx.slots)
                streamed_parts: list[str] = []

                if should_live_stream and event_queue is not None:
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
                    raise RuntimeError("Supervisor LLM returned empty response.")

                token_totals["prompt"] += response.prompt_tokens
                token_totals["completion"] += response.completion_tokens
                token_totals["cached"] += response.cached_tokens
                token_totals["reasoning"] += response.reasoning_tokens

            except Exception as exc:
                _emit(
                    StreamErrorEvent(
                        data=StreamErrorData(
                            code="MULTI_AGENT_LLM_FAILED",
                            stage="report",
                            retryable=True,
                            message_en=(
                                f"Supervisor LLM unavailable ({type(exc).__name__}); "
                                "using verified fallback."
                            ),
                            message_ar=(
                                f"تعذّر الاتصال بوكيل التنسيق ({type(exc).__name__})؛ "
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
                messages.append(
                    AgentMessage(
                        role="assistant",
                        content=response.content,
                        tool_calls=response.tool_calls,
                    ).to_openai_dict()
                )
                outputs, terminal_reply = await self._execute_supervisor_batch(
                    tool_calls=response.tool_calls,
                    guardrails=guardrails,
                    ctx=ctx,
                    emit_event=_emit,
                    tool_trace=tool_trace,
                    step_counter=_next_step,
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

            # Final natural-language draft from the Supervisor -> send to Critic Agent
            raw_final_text = response.content.strip()
            if should_live_stream and already_streamed_text and streamed_parts:
                rendered_final_text = "".join(streamed_parts).strip()
                unknown_slots = list(stream_renderer.unknown_slots)
            else:
                rendered_final_text, unknown_slots = ctx.slots.render_text(raw_final_text)

            critic_step = _next_step()
            t_critic = time.perf_counter()
            if AgentRole.CRITIC.value not in agents_invoked:
                agents_invoked.append(AgentRole.CRITIC.value)
            _emit(
                AgentStepEvent(
                    data=AgentStepData(
                        step_index=critic_step,
                        tool="critic_review",
                        reason="Verify numeric grounding, constraints, and strategic consistency.",
                        status="running",
                        reasoning_effort=guardrails.current_effort,
                        agent_role=AgentRole.CRITIC.value,
                    )
                )
            )
            trust_report, verdict = await self.critic.review(
                rendered_text=rendered_final_text,
                unknown_slots=unknown_slots,
                ctx=ctx,
                specialists_invoked=specialists_invoked,
                locale=active_locale,
            )
            critic_ms = round((time.perf_counter() - t_critic) * 1000.0, 2)
            token_totals["prompt"] += verdict.prompt_tokens
            token_totals["completion"] += verdict.completion_tokens
            token_totals["cached"] += verdict.cached_tokens
            token_totals["reasoning"] += verdict.reasoning_tokens

            _emit(
                AgentStepEvent(
                    data=AgentStepData(
                        step_index=critic_step,
                        tool="critic_review",
                        reason=(
                            "Approved response."
                            if verdict.approved
                            else f"Revision requested: {verdict.feedback[:120]}"
                        ),
                        status="completed" if verdict.approved else "blocked",
                        reasoning_effort=guardrails.current_effort,
                        latency_ms=critic_ms,
                        agent_role=AgentRole.CRITIC.value,
                    )
                )
            )
            agent_trace.append(
                {
                    "agent_role": AgentRole.CRITIC.value,
                    "task": "Review draft response",
                    "reason": "Trust Gate + reflection audit",
                    "status": "approved" if verdict.approved else "rejected",
                    "tools_called": ["trust_verifier"]
                    + (["llm_critic"] if verdict.llm_reviewed else []),
                    "steps_taken": 1,
                    "latency_ms": critic_ms,
                    "issues": verdict.issues,
                }
            )

            if verdict.approved:
                break

            if critic_retries_used < self.guardrail_config.max_trust_retries:
                critic_retries_used += 1
                guardrails.escalate_reasoning("high")
                messages.append({"role": "assistant", "content": raw_final_text})
                messages.append(
                    {
                        "role": "system",
                        "content": build_trust_correction_instruction(
                            active_locale,
                            verdict.feedback or "Critic agent requested revision.",
                            list(ctx.slots.all_slots().keys()),
                        ),
                    }
                )
                already_streamed_text = False
                continue

            used_fallback = True
            rendered_final_text = self._build_safe_fallback(ctx=ctx, locale=active_locale)
            unknown_slots = []
            break

        if trust_report is None or used_fallback or not trust_report.passed:
            trust_report = self.critic.verify_deterministic(
                rendered_text=rendered_final_text,
                unknown_slots=unknown_slots,
                ctx=ctx,
            )

        if event_queue is not None and not already_streamed_text and rendered_final_text:
            chunk_size = 80
            for idx in range(0, len(rendered_final_text), chunk_size):
                _emit(
                    TextDeltaEvent(
                        data=TextDeltaData(delta=rendered_final_text[idx : idx + chunk_size])
                    )
                )

        report_payload: ReportPayload | None = None
        if (
            ctx.memory.last_or_result is not None
            or ctx.memory.last_game_result is not None
            or ctx.memory.last_coordination_result is not None
        ) and (
            any(
                t
                in {
                    "run_optimization",
                    "compute_unit_economics",
                    "compare_scenarios",
                    "simulate_competitor_response",
                    "coordinate_team_stackelberg",
                }
                for t in tools_used_names
            )
        ):
            report_payload = ReportPayload(
                business_id=ctx.profile.business_id,
                session_id=session_id,
                locale=active_locale,
                currency=ctx.profile.currency,
                profile_snapshot=ctx.profile,
                financial_result=ctx.memory.last_financial_result,
                or_result=ctx.memory.last_or_result,
                game_result=ctx.memory.last_game_result,
                coordination_result=ctx.memory.last_coordination_result,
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
            agent_trace=agent_trace,
            agents_invoked=agents_invoked,
            events=events,
            steps_taken=supervisor_steps,
            reasoning_effort_peak=guardrails.peak_effort,
            total_prompt_tokens=token_totals["prompt"],
            total_completion_tokens=token_totals["completion"],
            total_cached_tokens=token_totals["cached"],
            total_reasoning_tokens=token_totals["reasoning"],
            used_fallback=used_fallback,
        )

    async def _execute_supervisor_batch(
        self,
        *,
        tool_calls: list[ToolCallSpec],
        guardrails: AgentGuardrails,
        ctx: ToolExecutionContext,
        emit_event: Callable[[StreamEvent], None],
        tool_trace: list[dict[str, Any]],
        step_counter: Callable[[], int],
    ) -> tuple[list[tuple[ToolCallSpec, AgentToolOutput]], str | None]:
        """Run Supervisor tool calls: mutating specialists first, then parallel specialists."""
        step_idx = step_counter()
        validated: list[ValidatedToolCall] = [
            guardrails.validate_call(tc) for tc in tool_calls
        ]

        def _is_mutating_call(v: ValidatedToolCall) -> bool:
            if v.call.name != "delegate_to_agent":
                return False
            target = str(v.call.arguments.get("agent", ""))
            return target in {r.value for r in MUTATING_SPECIALIST_ROLES}

        for v in validated:
            if v.is_executable:
                target_label = (
                    f"delegate:{v.call.arguments.get('agent', '?')}"
                    if v.call.name == "delegate_to_agent"
                    else v.call.name
                )
                emit_event(
                    AgentStepEvent(
                        data=AgentStepData(
                            step_index=step_idx,
                            tool=target_label,
                            reason=v.reason,
                            status="running",
                            reasoning_effort=guardrails.current_effort,
                            agent_role=AgentRole.SUPERVISOR.value,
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

        mutating = [v for v in validated if _is_mutating_call(v)]
        concurrent = [v for v in validated if not _is_mutating_call(v)]

        raw_results: dict[str, tuple[ToolCallSpec, AgentToolOutput, float]] = {}
        for v in mutating:
            tc, out, ms = await _run_one(v)
            raw_results[tc.id] = (tc, out, ms)
            if ctx.profile_changed:
                guardrails.invalidate_turn_cache()

        if concurrent:
            gathered = await asyncio.gather(*(_run_one(v) for v in concurrent))
            for tc, out, ms in gathered:
                raw_results[tc.id] = (tc, out, ms)

        ordered: list[tuple[ToolCallSpec, AgentToolOutput]] = []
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
            target_label = (
                f"delegate:{tc.arguments.get('agent', '?')}"
                if tc.name == "delegate_to_agent"
                else tc.name
            )
            emit_event(
                AgentStepEvent(
                    data=AgentStepData(
                        step_index=step_idx,
                        tool=target_label,
                        reason=v.reason or str(tc.arguments.get("reason", "")),
                        status=step_status,  # type: ignore[arg-type]
                        reasoning_effort=guardrails.current_effort,
                        latency_ms=ms,
                        agent_role=AgentRole.SUPERVISOR.value,
                    )
                )
            )
            tool_trace.append(
                {
                    "step_index": step_idx,
                    "agent_role": AgentRole.SUPERVISOR.value,
                    "tool_name": target_label,
                    "reason": v.reason or str(tc.arguments.get("reason", "")),
                    "status": out.status,
                    "latency_ms": ms,
                    "reasoning_effort": guardrails.current_effort,
                    "error_message": out.error_message,
                }
            )
            ordered.append((tc, out))
            if out.is_terminal and out.terminal_response:
                terminal_reply = out.terminal_response

        return ordered, terminal_reply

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
        """Execute a complete multi-agent decision turn and return `AgentTurnResult`."""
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
        """Yield live `StreamEvent` objects tagged by `agent_role`."""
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
                            code="MULTI_AGENT_INTERNAL_ERROR",
                            stage="report",
                            retryable=False,
                            message_en=str(exc),
                            message_ar=f"حدث خطأ غير متوقع في نظام الوكلاء: {exc}",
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
