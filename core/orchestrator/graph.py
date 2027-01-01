"""Rita 6-Stage LangGraph Orchestrator (`core/orchestrator/graph.py`).

Owner: يوسف مصطفى (`core/orchestrator`).
Fixed 6-stage StateGraph pipeline:
    intake -> diagnostic
        ├─[missing core facts]──> report (diagnostic questions)
        └─[complete]────────────> compute -> optimize -> plan -> report (synthesis + trust/critic)

Every tool call executes through `execute_*_tool_with_retry(...)` returning a locked
`ToolResult[T]` envelope with retry, timeout, degradation, and SSE event coordination.
"""

from __future__ import annotations

import contextlib
import re
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any
from uuid import uuid4

from langgraph.graph import END, StateGraph

from core.contracts.common import Locale, ProvenanceType
from core.contracts.events import (
    EngineResultData,
    EngineResultEvent,
    ORAllocationEventItem,
    ORResultData,
    ORResultEvent,
    PlanPlaybookSummary,
    PlanReadyData,
    PlanReadyEvent,
    ProfileFactPatchItem,
    ProfilePatchData,
    ProfilePatchEvent,
    ReportReadyData,
    ReportReadyEvent,
    StageUpdateData,
    StageUpdateEvent,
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
from core.contracts.optimization import BudgetAllocationRequest, OptimizationModelName
from core.contracts.playbooks_and_trust import PlaybookSelectionResult, TrustVerificationReport
from core.contracts.protocols import (
    AgentLLMProtocol,
    CheckpointerFactoryProtocol,
    DataAnalyzerProtocol,
    DiagnosticExtractorProtocol,
    FinancialEngineProtocol,
    LLMGatewayProtocol,
    PlaybookSelectorProtocol,
    ProfileRepositoryProtocol,
    ResearcherProtocol,
    TrustVerifierProtocol,
)
from core.contracts.tools import PipelineStage, ReportPayload, RetryPolicy
from core.optimization.registry import OptimizationRegistry
from core.orchestrator.adapters import (
    BasicNumericTrustVerifier,
    DefaultFinancialEngineAdapter,
    DeterministicLocalGateway,
    EmptyPlaybookSelector,
    InMemoryProfileRepository,
    NoOpResearcherAdapter,
    RuleBasedDiagnosticExtractor,
    detect_locale,
)
from core.orchestrator.agent.guardrails import GuardrailConfig
from core.orchestrator.agent.loop import AutonomousAgentRunner
from core.orchestrator.agent.memory import AgentMemory
from core.orchestrator.agent.registry import AgentToolRegistry
from core.orchestrator.checkpointer import create_orchestrator_checkpointer
from core.orchestrator.execution import (
    DEFAULT_RETRY_POLICIES,
    execute_async_tool_with_retry,
    execute_sync_tool_with_retry,
)
from core.orchestrator.multi_agent import (
    AgentRole,
    MultiAgentRunner,
    SpecialistSpec,
)
from core.orchestrator.prompts import (
    build_synthesis_system_prompt,
    build_synthesis_user_prompt,
    render_diagnostic_question,
    render_grounded_or_summary,
)
from core.orchestrator.state import OrchestratorIntent, RitaGraphState
from core.orchestrator.tool_bridge import (
    build_budget_allocation_request,
    build_financial_request,
    missing_facts_for_budget_or,
)


@dataclass
class OrchestratorDependencies:
    """Dependency injection container decoupling `core/orchestrator` from all peer modules."""

    profile_repo: ProfileRepositoryProtocol = field(default_factory=InMemoryProfileRepository)
    gateway: LLMGatewayProtocol = field(default_factory=DeterministicLocalGateway)
    extractor: DiagnosticExtractorProtocol = field(default_factory=RuleBasedDiagnosticExtractor)
    financial_engine: FinancialEngineProtocol = field(default_factory=DefaultFinancialEngineAdapter)
    or_registry: OptimizationRegistry = field(default_factory=OptimizationRegistry)
    playbook_selector: PlaybookSelectorProtocol = field(default_factory=EmptyPlaybookSelector)
    researcher: ResearcherProtocol = field(default_factory=NoOpResearcherAdapter)
    trust_verifier: TrustVerifierProtocol = field(default_factory=BasicNumericTrustVerifier)
    data_analyzer: DataAnalyzerProtocol | None = None
    agent_llm: AgentLLMProtocol | None = None
    tool_registry: AgentToolRegistry | None = None
    guardrail_config: GuardrailConfig | None = None
    checkpointer_factory: CheckpointerFactoryProtocol | None = None
    postgres_dsn: str | None = None
    checkpointer: Any = None
    retry_policies: dict[PipelineStage, RetryPolicy] = field(
        default_factory=lambda: dict(DEFAULT_RETRY_POLICIES)
    )
    use_llm_for_synthesis: bool = False
    use_autonomous_agent: bool = False
    use_multi_agent: bool = False
    enable_llm_critic: bool = True
    specialist_specs: dict[AgentRole, SpecialistSpec] | None = None
    specialist_llms: dict[AgentRole, AgentLLMProtocol] | None = None
    critic_llm: AgentLLMProtocol | None = None


class RitaOrchestrator:
    """Compiled 6-Stage LangGraph StateGraph driving Rita's bilingual decision sessions."""

    def __init__(self, deps: OrchestratorDependencies | None = None) -> None:
        self.deps = deps or OrchestratorDependencies()
        self._checkpointer = self.deps.checkpointer or create_orchestrator_checkpointer(
            postgres_dsn=self.deps.postgres_dsn,
            factory=self.deps.checkpointer_factory,
        )
        self._agent_runner: AutonomousAgentRunner | MultiAgentRunner | None = (
            self._build_agent_runner()
        )
        self._graph = self._compile_graph()
        self._agent_graph = self._compile_agent_graph() if self._agent_runner is not None else None

    @property
    def agent_mode(self) -> str:
        """Active orchestration mode: `multi_agent`, `autonomous_agent`, or `pipeline`."""
        if isinstance(self._agent_runner, MultiAgentRunner):
            return "multi_agent"
        if isinstance(self._agent_runner, AutonomousAgentRunner):
            return "autonomous_agent"
        return "pipeline"

    @property
    def agent_roster(self) -> list[str]:
        """List of active agent roles (7 roles in multi-agent mode)."""
        if isinstance(self._agent_runner, MultiAgentRunner):
            return self._agent_runner.roster
        if isinstance(self._agent_runner, AutonomousAgentRunner):
            return ["rita"]
        return []

    def _build_agent_runner(self) -> AutonomousAgentRunner | MultiAgentRunner | None:
        if not (self.deps.use_multi_agent or self.deps.use_autonomous_agent):
            return None
        llm: AgentLLMProtocol | None = self.deps.agent_llm
        if llm is None and isinstance(self.deps.gateway, AgentLLMProtocol):
            llm = self.deps.gateway
        if llm is None:
            raise ValueError(
                "use_multi_agent=True / use_autonomous_agent=True requires `deps.agent_llm` "
                "or a `deps.gateway` implementing `AgentLLMProtocol` (e.g. `LiteLLMGateway`)."
            )
        if self.deps.use_multi_agent:
            return MultiAgentRunner(
                llm=llm,
                profile_repo=self.deps.profile_repo,
                extractor=self.deps.extractor,
                financial_engine=self.deps.financial_engine,
                or_registry=self.deps.or_registry,
                playbook_selector=self.deps.playbook_selector,
                researcher=self.deps.researcher,
                trust_verifier=self.deps.trust_verifier,
                data_analyzer=self.deps.data_analyzer,
                base_tool_registry=self.deps.tool_registry,
                specialist_specs=self.deps.specialist_specs,
                specialist_llms=self.deps.specialist_llms,
                critic_llm=self.deps.critic_llm,
                enable_llm_critic=self.deps.enable_llm_critic,
                guardrail_config=self.deps.guardrail_config,
            )
        return AutonomousAgentRunner(
            llm=llm,
            profile_repo=self.deps.profile_repo,
            extractor=self.deps.extractor,
            financial_engine=self.deps.financial_engine,
            or_registry=self.deps.or_registry,
            playbook_selector=self.deps.playbook_selector,
            researcher=self.deps.researcher,
            trust_verifier=self.deps.trust_verifier,
            data_analyzer=self.deps.data_analyzer,
            tool_registry=self.deps.tool_registry,
            guardrail_config=self.deps.guardrail_config,
        )

    def _compile_agent_graph(self) -> Any:
        """Compile a LangGraph checkpointed wrapper around the autonomous tool-calling agent."""
        builder: StateGraph[RitaGraphState] = StateGraph(RitaGraphState)
        builder.add_node("autonomous_agent", self._node_autonomous_agent)
        builder.set_entry_point("autonomous_agent")
        builder.add_edge("autonomous_agent", END)
        return builder.compile(checkpointer=self._checkpointer)

    async def _node_autonomous_agent(self, state: RitaGraphState) -> dict[str, Any]:
        assert self._agent_runner is not None
        res = await self._agent_runner.run_turn(
            session_id=state["session_id"],
            user_message=state["user_message"],
            profile=state["profile"],
            memory=state.get("agent_memory"),
            locale=state.get("locale"),
            uploaded_file_bytes=state.get("uploaded_file_bytes"),
            uploaded_filename=state.get("uploaded_filename"),
        )
        return {
            "sanitized_message": res.sanitized_message,
            "locale": res.locale,
            "profile": res.profile,
            "agent_memory": res.memory,
            "financial_result": res.financial_result,
            "or_result": res.or_result,
            "game_result": res.game_result,
            "coordination_result": res.coordination_result,
            "playbook_selection": res.playbook_selection,
            "selected_playbooks": res.selected_playbooks,
            "research_bundle": res.research_bundle,
            "draft_response": res.final_response,
            "final_response": res.final_response,
            "trust_report": res.trust_report,
            "report_payload": res.report_payload,
            "tool_trace": res.tool_trace,
            "agent_trace": res.agent_trace,
            "agents_invoked": res.agents_invoked,
            "events": res.events,
            "steps_taken": res.steps_taken,
            "reasoning_effort_peak": res.reasoning_effort_peak,
            "total_prompt_tokens": res.total_prompt_tokens,
            "total_completion_tokens": res.total_completion_tokens,
            "total_cached_tokens": res.total_cached_tokens,
            "total_reasoning_tokens": res.total_reasoning_tokens,
            "used_fallback": res.used_fallback,
            "uploaded_file_bytes": None,
            "uploaded_filename": None,
        }

    def _compile_graph(self) -> Any:
        builder: StateGraph[RitaGraphState] = StateGraph(RitaGraphState)

        # Fixed 6 stages: intake -> diagnostic -> compute -> optimize -> plan -> report
        builder.add_node(PipelineStage.INTAKE.value, self._node_intake)
        builder.add_node(PipelineStage.DIAGNOSTIC.value, self._node_diagnostic)
        builder.add_node(PipelineStage.COMPUTE.value, self._node_compute)
        builder.add_node(PipelineStage.OPTIMIZE.value, self._node_optimize)
        builder.add_node(PipelineStage.PLAN.value, self._node_plan)
        builder.add_node(PipelineStage.REPORT.value, self._node_report)

        builder.set_entry_point(PipelineStage.INTAKE.value)
        builder.add_edge(PipelineStage.INTAKE.value, PipelineStage.DIAGNOSTIC.value)
        builder.add_conditional_edges(
            PipelineStage.DIAGNOSTIC.value,
            self._route_after_diagnostic,
            {
                OrchestratorIntent.DIAGNOSTIC_NEEDED.value: PipelineStage.REPORT.value,
                OrchestratorIntent.FULL_PIPELINE.value: PipelineStage.COMPUTE.value,
            },
        )
        builder.add_edge(PipelineStage.COMPUTE.value, PipelineStage.OPTIMIZE.value)
        builder.add_edge(PipelineStage.OPTIMIZE.value, PipelineStage.PLAN.value)
        builder.add_edge(PipelineStage.PLAN.value, PipelineStage.REPORT.value)
        builder.add_edge(PipelineStage.REPORT.value, END)

        return builder.compile(checkpointer=self._checkpointer)

    def _policy(self, stage: PipelineStage) -> RetryPolicy:
        return self.deps.retry_policies.get(stage, DEFAULT_RETRY_POLICIES[stage])

    # ------------------------------------------------------------------
    # Stage 1: INTAKE
    # ------------------------------------------------------------------

    async def _node_intake(self, state: RitaGraphState) -> dict[str, Any]:
        events: list[StreamEvent] = [
            StageUpdateEvent(
                data=StageUpdateData(
                    step="intake",
                    status="running",
                    label_en="Receiving message & sanitizing PII...",
                    label_ar="جاري استلام الرسالة وتأمين الخصوصية...",
                )
            )
        ]
        tool_trace: list[dict[str, Any]] = []

        raw_message = state["user_message"]
        sanitized = self.deps.gateway.scrub_pii(raw_message)

        profile = state["profile"]
        hydrate_res = await execute_async_tool_with_retry(
            tool_name="profile.get_snapshot",
            stage=PipelineStage.INTAKE,
            fn=lambda: self.deps.profile_repo.get_snapshot(profile.business_id),
            policy=self._policy(PipelineStage.INTAKE),
        )
        tool_trace.append(hydrate_res.audit_entry())
        if hydrate_res.is_ok and hydrate_res.data is not None:
            # Merge any already-persisted facts with incoming snapshot facts
            merged_facts = dict(hydrate_res.data.facts)
            merged_facts.update(profile.facts)
            profile = hydrate_res.data.model_copy(
                update={
                    "locale": profile.locale,
                    "currency": profile.currency,
                    "niche": profile.niche,
                    "facts": merged_facts,
                }
            )

        locale = state.get("locale") or detect_locale(sanitized, fallback=profile.locale)
        profile = profile.model_copy(update={"locale": locale})

        events.append(
            StageUpdateEvent(
                data=StageUpdateData(
                    step="intake",
                    status="completed",
                    label_en="Input sanitized & profile loaded",
                    label_ar="تم تأمين المدخلات وتحميل ملف البيزنس",
                )
            )
        )
        return {
            "sanitized_message": sanitized,
            "locale": locale,
            "profile": profile,
            "extracted_facts": [],
            "missing_facts": [],
            "financial_result": None,
            "or_request": None,
            "or_result": None,
            "playbook_selection": None,
            "selected_playbooks": [],
            "research_bundle": None,
            "draft_response": "",
            "final_response": "",
            "trust_report": None,
            "report_payload": None,
            "tool_trace": tool_trace,
            "events": events,
            "retry_count": 0,
            "trust_feedback": None,
            "fatal_error": None,
        }

    # ------------------------------------------------------------------
    # Stage 2: DIAGNOSTIC
    # ------------------------------------------------------------------

    async def _node_diagnostic(self, state: RitaGraphState) -> dict[str, Any]:
        events: list[StreamEvent] = list(state.get("events", []))
        tool_trace: list[dict[str, Any]] = list(state.get("tool_trace", []))
        profile = state["profile"]
        locale = state["locale"]

        events.append(
            StageUpdateEvent(
                data=StageUpdateData(
                    step="diagnostic",
                    status="running",
                    label_en="Extracting verified facts & diagnosing bottleneck...",
                    label_ar="جاري استخلاص الحقائق وتشخيص عنق الزجاجة...",
                )
            )
        )

        extract_res = await execute_async_tool_with_retry(
            tool_name="diagnostic.extract_facts",
            stage=PipelineStage.DIAGNOSTIC,
            fn=lambda: self.deps.extractor.extract_facts(
                user_message=state["sanitized_message"],
                profile=profile,
                locale=locale,
            ),
            policy=self._policy(PipelineStage.DIAGNOSTIC),
            provenance_type=ProvenanceType.USER_DATA,
        )
        tool_trace.append(extract_res.audit_entry())
        extracted = extract_res.data or []

        if extracted:
            profile = profile.upsert_facts(extracted)
            persist_res = await execute_async_tool_with_retry(
                tool_name="profile.upsert_facts",
                stage=PipelineStage.DIAGNOSTIC,
                fn=lambda: self.deps.profile_repo.upsert_facts(
                    profile.business_id,
                    list(profile.facts.values()),
                ),
                policy=self._policy(PipelineStage.DIAGNOSTIC),
            )
            tool_trace.append(persist_res.audit_entry())

            events.append(
                ProfilePatchEvent(
                    data=ProfilePatchData(
                        facts_updated=[
                            ProfileFactPatchItem(
                                key=f.key,
                                value=profile.facts[f.key].value,
                                currency=profile.facts[f.key].currency,
                                type=profile.facts[f.key].provenance_type,
                                version=profile.facts[f.key].version,
                            )
                            for f in extracted
                        ]
                    )
                )
            )

        stage, bottleneck = self.deps.extractor.classify_business(profile)
        profile = profile.model_copy(update={"stage": stage, "bottleneck": bottleneck})

        explicit_req = state.get("explicit_or_request")
        missing = [] if explicit_req is not None else missing_facts_for_budget_or(profile)
        intent = (
            OrchestratorIntent.DIAGNOSTIC_NEEDED.value
            if missing
            else OrchestratorIntent.FULL_PIPELINE.value
        )

        events.append(
            StageUpdateEvent(
                data=StageUpdateData(
                    step="diagnostic",
                    status="completed",
                    label_en="Diagnostic complete",
                    label_ar="تم التشخيص وتحديث ملف البيزنس",
                )
            )
        )
        return {
            "profile": profile,
            "extracted_facts": extracted,
            "missing_facts": missing,
            "intent": intent,
            "tool_trace": tool_trace,
            "events": events,
        }

    @staticmethod
    def _route_after_diagnostic(state: RitaGraphState) -> str:
        return state["intent"]

    # ------------------------------------------------------------------
    # Stage 3: COMPUTE (Deterministic Financial Engine)
    # ------------------------------------------------------------------

    async def _node_compute(self, state: RitaGraphState) -> dict[str, Any]:
        events: list[StreamEvent] = list(state.get("events", []))
        tool_trace: list[dict[str, Any]] = list(state.get("tool_trace", []))
        profile = state["profile"]

        fin_req = build_financial_request(profile)
        if fin_req is None:
            events.append(
                StageUpdateEvent(
                    data=StageUpdateData(
                        step="compute",
                        status="skipped",
                        label_en="Financial baseline skipped (using explicit OR request)",
                        label_ar="تم تجاوز الحساب المالي الأساسي (استخدام طلب OR مباشر)",
                    )
                )
            )
            return {"financial_result": None, "tool_trace": tool_trace, "events": events}

        events.append(
            StageUpdateEvent(
                data=StageUpdateData(
                    step="compute",
                    status="running",
                    label_en="Computing unit economics & 3 scenarios...",
                    label_ar="جاري حساب اقتصاديات الوحدة والسيناريوهات الثلاثة...",
                )
            )
        )

        compute_res = await execute_sync_tool_with_retry(
            tool_name="engine.compute",
            stage=PipelineStage.COMPUTE,
            fn=lambda: self.deps.financial_engine.compute(fin_req),
            policy=self._policy(PipelineStage.COMPUTE),
            provenance_type=ProvenanceType.COMPUTED,
        )
        tool_trace.append(compute_res.audit_entry())

        if not compute_res.is_ok or compute_res.data is None:
            events.append(
                StreamErrorEvent(
                    data=StreamErrorData(
                        code=compute_res.error_code or "COMPUTE_FAILED",
                        stage=PipelineStage.COMPUTE.value,
                        retryable=False,
                        message_en=f"Financial computation failed: {compute_res.error_message}",
                        message_ar=f"فشل المحرك المالي: {compute_res.error_message}",
                    )
                )
            )
            events.append(
                StageUpdateEvent(
                    data=StageUpdateData(
                        step="compute",
                        status="failed",
                        label_en="Financial calculation failed",
                        label_ar="فشل تشغيل المحرك المالي",
                    )
                )
            )
            return {
                "financial_result": None,
                "fatal_error": compute_res.error_message,
                "tool_trace": tool_trace,
                "events": events,
            }

        fin_result = compute_res.data
        events.append(
            EngineResultEvent(
                data=EngineResultData(
                    net_margin_per_order=fin_result.net_margin_per_order,
                    breakeven_cpa=fin_result.breakeven_cpa,
                    breakeven_roas=fin_result.breakeven_roas,
                    monthly_net_profit=fin_result.monthly_net_profit,
                    scenarios=fin_result.scenarios.model_dump(),
                )
            )
        )
        events.append(
            StageUpdateEvent(
                data=StageUpdateData(
                    step="compute",
                    status="completed",
                    label_en="Unit economics computed",
                    label_ar="تم حساب اقتصاديات الوحدة بنجاح",
                )
            )
        )
        return {"financial_result": fin_result, "tool_trace": tool_trace, "events": events}

    # ------------------------------------------------------------------
    # Stage 4: OPTIMIZE (Operations Research Engine)
    # ------------------------------------------------------------------

    async def _node_optimize(self, state: RitaGraphState) -> dict[str, Any]:
        events: list[StreamEvent] = list(state.get("events", []))
        tool_trace: list[dict[str, Any]] = list(state.get("tool_trace", []))
        if state.get("fatal_error"):
            return {"or_result": None, "tool_trace": tool_trace, "events": events}

        profile = state["profile"]
        fin_result = state.get("financial_result")

        events.append(
            StageUpdateEvent(
                data=StageUpdateData(
                    step="optimize",
                    status="running",
                    label_en="Solving optimal decision via Operations Research...",
                    label_ar="جاري حساب القرار الأمثل عبر محرّك بحوث العمليات...",
                )
            )
        )

        or_req = state.get("explicit_or_request")
        if or_req is None:
            or_req, _ = build_budget_allocation_request(profile, financial_result=fin_result)
        assert or_req is not None

        opt_res = await execute_sync_tool_with_retry(
            tool_name="optimization.budget_allocation",
            stage=PipelineStage.OPTIMIZE,
            fn=lambda: self.deps.or_registry.solve(
                OptimizationModelName.BUDGET_ALLOCATION, or_req
            ),
            policy=self._policy(PipelineStage.OPTIMIZE),
            provenance_type=ProvenanceType.OPTIMIZED,
        )
        tool_trace.append(opt_res.audit_entry())

        if not opt_res.is_ok or opt_res.data is None:
            events.append(
                StreamErrorEvent(
                    data=StreamErrorData(
                        code=opt_res.error_code or "OPTIMIZE_FAILED",
                        stage=PipelineStage.OPTIMIZE.value,
                        retryable=False,
                        message_en=f"Optimization solver failed: {opt_res.error_message}",
                        message_ar=f"فشل محرك بحوث العمليات: {opt_res.error_message}",
                    )
                )
            )
            events.append(
                StageUpdateEvent(
                    data=StageUpdateData(
                        step="optimize",
                        status="failed",
                        label_en="Optimization failed",
                        label_ar="فشل تشغيل محرك الـ OR",
                    )
                )
            )
            return {
                "or_request": or_req,
                "or_result": None,
                "fatal_error": opt_res.error_message,
                "tool_trace": tool_trace,
                "events": events,
            }

        or_result = opt_res.data
        binding = or_result.binding_constraints[0] if or_result.binding_constraints else None
        events.append(
            ORResultEvent(
                data=ORResultData(
                    model_name=or_result.model_name.value,
                    status=or_result.status.value,
                    objective_uplift_pct=or_result.objective_uplift_pct,
                    baseline_objective=or_result.baseline_objective,
                    optimal_objective=or_result.optimal_objective,
                    allocations=[
                        ORAllocationEventItem(
                            channel=a.channel_id,
                            current=a.current_spend,
                            optimal=a.optimal_spend,
                        )
                        for a in or_result.allocations
                    ],
                    binding_constraint=binding,
                    shadow_prices=[
                        sp.model_dump(mode="json")
                        for sp in or_result.shadow_prices
                        if sp.is_binding
                    ],
                    relaxation_summary=(
                        or_result.relaxation_report.model_dump(mode="json")
                        if or_result.relaxation_report is not None
                        else None
                    ),
                )
            )
        )
        events.append(
            StageUpdateEvent(
                data=StageUpdateData(
                    step="optimize",
                    status="completed",
                    label_en="Optimal mathematical solution verified",
                    label_ar="تم إيجاد الحل الرياضي الأمثل",
                )
            )
        )
        return {
            "or_request": or_req,
            "or_result": or_result,
            "tool_trace": tool_trace,
            "events": events,
        }

    # ------------------------------------------------------------------
    # Stage 5: PLAN (Hard-Filtered Playbooks + Cached Background Research)
    # ------------------------------------------------------------------

    async def _node_plan(self, state: RitaGraphState) -> dict[str, Any]:
        events: list[StreamEvent] = list(state.get("events", []))
        tool_trace: list[dict[str, Any]] = list(state.get("tool_trace", []))
        if state.get("fatal_error"):
            return {"selected_playbooks": [], "tool_trace": tool_trace, "events": events}

        profile = state["profile"]
        locale = state["locale"]

        events.append(
            StageUpdateEvent(
                data=StageUpdateData(
                    step="plan",
                    status="running",
                    label_en="Selecting playbooks & checking cached niche research...",
                    label_ar="جاري اختيار خطة التنفيذ ومراجعة أبحاث القطاع المخزّنة...",
                )
            )
        )

        pb_res = await execute_sync_tool_with_retry(
            tool_name="playbooks.select",
            stage=PipelineStage.PLAN,
            fn=lambda: self.deps.playbook_selector.select(profile=profile, limit=2),
            policy=self._policy(PipelineStage.PLAN),
            provenance_type=ProvenanceType.SOURCED,
        )
        tool_trace.append(pb_res.audit_entry())
        selection = pb_res.data if pb_res.is_ok and pb_res.data is not None else (
            PlaybookSelectionResult()
        )

        # Non-blocking read of cached background ResearchBundle (NEVER blocks interactive turn)
        res_tool = await execute_sync_tool_with_retry(
            tool_name="research.get_cached_bundle",
            stage=PipelineStage.PLAN,
            fn=lambda: self.deps.researcher.get_cached_bundle(niche=profile.niche),
            policy=self._policy(PipelineStage.PLAN),
            provenance_type=ProvenanceType.SOURCED,
        )
        tool_trace.append(res_tool.audit_entry())
        research_bundle = res_tool.data if res_tool.is_ok else None

        summaries: list[PlanPlaybookSummary] = []
        for pb in selection.selected:
            loc_content = pb.locales.get(locale) or next(iter(pb.locales.values()))
            summaries.append(
                PlanPlaybookSummary(
                    playbook_id=pb.id,
                    title=loc_content.title,
                    evidence_status=pb.evidence_status.value,
                    steps=loc_content.steps,
                )
            )

        events.append(
            PlanReadyEvent(
                data=PlanReadyData(
                    playbooks=summaries,
                    missing_required_facts=selection.missing_required_facts,
                    research_bundle_id=(
                        research_bundle.bundle_id if research_bundle is not None else None
                    ),
                )
            )
        )
        events.append(
            StageUpdateEvent(
                data=StageUpdateData(
                    step="plan",
                    status="completed",
                    label_en="Action plan assembled",
                    label_ar="تم تجهيز خطة التنفيذ",
                )
            )
        )
        return {
            "playbook_selection": selection,
            "selected_playbooks": selection.selected,
            "research_bundle": research_bundle,
            "tool_trace": tool_trace,
            "events": events,
        }

    # ------------------------------------------------------------------
    # Stage 6: REPORT (Grounded Synthesis + Trust/Critic Gate + ReportPayload)
    # ------------------------------------------------------------------

    async def _node_report(self, state: RitaGraphState) -> dict[str, Any]:
        events: list[StreamEvent] = list(state.get("events", []))
        tool_trace: list[dict[str, Any]] = list(state.get("tool_trace", []))
        locale = state["locale"]
        profile = state["profile"]

        events.append(
            StageUpdateEvent(
                data=StageUpdateData(
                    step="report",
                    status="running",
                    label_en="Verifying every number & preparing final report...",
                    label_ar="جاري التحقق البرمجي من كل رقم وتجهيز التقرير النهائي...",
                )
            )
        )

        # Case 1: Missing core facts -> bilingual diagnostic prompt
        if state.get("intent") == OrchestratorIntent.DIAGNOSTIC_NEEDED.value:
            reply = render_diagnostic_question(state.get("missing_facts", []), locale)
            trust_report = TrustVerificationReport(
                passed=True,
                verified_numbers=0,
                unverified_numbers=0,
                badges_attached=True,
                critic_passed=True,
            )
            events.append(
                StageUpdateEvent(
                    data=StageUpdateData(
                        step="report",
                        status="completed",
                        label_en="Diagnostic questions ready",
                        label_ar="أسئلة التشخيص جاهزة",
                    )
                )
            )
            return {
                "draft_response": reply,
                "final_response": reply,
                "trust_report": trust_report,
                "report_payload": None,
                "tool_trace": tool_trace,
                "events": events,
            }

        # Case 2: Fatal tool failure in compute/optimize
        if state.get("fatal_error") or state.get("or_result") is None:
            err_msg = (
                "عذرًا، حدث خطأ أثناء تشغيل المحرك الحتمي ولم أقم بأي تخمين للأرقام. "
                "يرجى مراجعة المدخلات والمحاولة مرة أخرى."
                if locale == Locale.AR
                else (
                    "Sorry, a deterministic tool failed and I refused to guess numbers. "
                    "Please check your inputs and try again."
                )
            )
            events.append(
                StageUpdateEvent(
                    data=StageUpdateData(
                        step="report",
                        status="failed",
                        label_en="Report blocked due to upstream tool error",
                        label_ar="تم إيقاف التقرير لخطأ في المحرك الحتمي",
                    )
                )
            )
            return {
                "final_response": err_msg,
                "trust_report": TrustVerificationReport(
                    passed=False,
                    verified_numbers=0,
                    unverified_numbers=0,
                    critic_passed=False,
                    rejection_reason=state.get("fatal_error"),
                ),
                "tool_trace": tool_trace,
                "events": events,
            }

        fin_result = state.get("financial_result")
        or_result = state["or_result"]
        assert or_result is not None
        playbooks = state.get("selected_playbooks", [])
        pb_selection = state.get("playbook_selection")
        research_bundle = state.get("research_bundle")

        # Build the complete verified number pool across all deterministic & sourced inputs
        pool = profile.verified_number_pool()
        if fin_result is not None:
            pool.update(fin_result.verified_number_pool())
        pool.update(or_result.verified_number_pool())
        if research_bundle is not None:
            pool.update(research_bundle.verified_number_pool())
        for pb in playbooks:
            locale_content = pb.locales.get(locale)
            if locale_content is not None:
                for s_idx, step_text in enumerate(locale_content.steps):
                    for m_idx, m in enumerate(re.finditer(r"\d+(?:\.\d+)?", step_text)):
                        pool[f"playbook:{pb.id}:{s_idx}:{m_idx}"] = float(m.group(0))

        # Generate draft response (LLM with 1 trust-guided retry, or deterministic renderer)
        final_text = ""
        trust_report: TrustVerificationReport | None = None
        retry_count = 0

        if self.deps.use_llm_for_synthesis and not isinstance(
            self.deps.gateway, DeterministicLocalGateway
        ):
            trust_feedback: str | None = None
            for attempt in range(2):
                retry_count = attempt
                sys_prompt = build_synthesis_system_prompt(locale)
                usr_prompt = build_synthesis_user_prompt(
                    user_message=state["sanitized_message"],
                    profile=profile,
                    financial_result=fin_result,
                    or_result=or_result,
                    playbooks=playbooks,
                    trust_feedback=trust_feedback,
                )

                async def _collect_stream(sp: str = sys_prompt, up: str = usr_prompt) -> str:
                    chunks: list[str] = []
                    async for delta in self.deps.gateway.stream_text(
                        system_prompt=sp,
                        user_prompt=up,
                        locale=locale,
                    ):
                        chunks.append(delta)
                    return "".join(chunks)

                synth_res = await execute_async_tool_with_retry(
                    tool_name="gateway.stream_text",
                    stage=PipelineStage.REPORT,
                    fn=_collect_stream,
                    policy=self._policy(PipelineStage.REPORT),
                )
                tool_trace.append(synth_res.audit_entry())

                if not synth_res.is_ok or not synth_res.data:
                    break

                candidate = synth_res.data
                rep = self.deps.trust_verifier.verify_text(
                    response_text=candidate,
                    verified_number_pool=pool,
                    binding_constraints=or_result.binding_constraints,
                )
                trust_report = rep
                if rep.passed and rep.critic_passed:
                    final_text = candidate
                    break
                trust_feedback = rep.rejection_reason

        # Guaranteed-safe deterministic fallback if offline OR LLM failed numeric trust gate
        if not final_text:
            final_text = render_grounded_or_summary(
                locale=locale,
                profile=profile,
                financial_result=fin_result,
                or_result=or_result,
                playbooks=playbooks,
            )
            # Append honest missing-fact questions if a hard-matched playbook was blocked
            if pb_selection is not None and pb_selection.follow_up_questions:
                header = (
                    "\n\n**أسئلة إضافية لتفعيل خطة عمل متخصصة بدون تخمين:**"
                    if locale == Locale.AR
                    else "\n\n**Additional facts needed to unlock a specialized playbook:**"
                )
                q_lines = [
                    f"- {q.question.for_locale(locale)}" for q in pb_selection.follow_up_questions
                ]
                final_text = final_text + header + "\n" + "\n".join(q_lines)

            trust_res = await execute_sync_tool_with_retry(
                tool_name="trust.verify_text",
                stage=PipelineStage.REPORT,
                fn=lambda: self.deps.trust_verifier.verify_text(
                    response_text=final_text,
                    verified_number_pool=pool,
                    binding_constraints=or_result.binding_constraints,
                ),
                policy=self._policy(PipelineStage.REPORT),
            )
            tool_trace.append(trust_res.audit_entry())
            trust_report = trust_res.data or TrustVerificationReport(
                passed=False,
                verified_numbers=0,
                unverified_numbers=0,
                rejection_reason=trust_res.error_message,
            )

        assert trust_report is not None
        report_payload = ReportPayload(
            business_id=profile.business_id,
            session_id=state["session_id"],
            locale=locale,
            currency=profile.currency,
            profile_snapshot=profile,
            financial_result=fin_result,
            or_result=or_result,
            selected_playbooks=playbooks,
            research_bundle=research_bundle,
            executive_summary=final_text,
            trust_report=trust_report,
            tool_trace=tool_trace,
        )

        events.append(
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
        events.append(
            ReportReadyEvent(
                data=ReportReadyData(
                    report_id=report_payload.report_id,
                    locale=locale.value,
                )
            )
        )
        events.append(
            StageUpdateEvent(
                data=StageUpdateData(
                    step="report",
                    status="completed",
                    label_en="Verified report ready",
                    label_ar="التقرير الموثّق جاهز",
                )
            )
        )
        return {
            "draft_response": final_text,
            "final_response": final_text,
            "trust_report": trust_report,
            "report_payload": report_payload,
            "retry_count": retry_count,
            "tool_trace": tool_trace,
            "events": events,
        }

    # ------------------------------------------------------------------
    # Public APIs (Graph Run + Typed SSE Async Generator)
    # ------------------------------------------------------------------

    async def run_turn(
        self,
        *,
        session_id: str,
        user_message: str,
        profile: BusinessProfileSnapshot,
        locale: Locale | None = None,
        explicit_or_request: BudgetAllocationRequest | None = None,
        uploaded_file_bytes: bytes | None = None,
        uploaded_filename: str | None = None,
    ) -> RitaGraphState:
        """Execute a complete decision turn (autonomous agent OR fixed 6-stage pipeline)."""
        init_state: RitaGraphState = {
            "session_id": session_id,
            "business_id": profile.business_id,
            "user_message": user_message,
            "profile": profile,
            "explicit_or_request": explicit_or_request,
            "uploaded_file_bytes": uploaded_file_bytes,
            "uploaded_filename": uploaded_filename,
            "events": [],
            "tool_trace": [],
        }
        if locale is not None:
            init_state["locale"] = locale

        config = {"configurable": {"thread_id": session_id}}
        if self._agent_graph is not None and explicit_or_request is None:
            result: RitaGraphState = await self._agent_graph.ainvoke(init_state, config=config)
            return result

        result = await self._graph.ainvoke(init_state, config=config)
        return result

    async def stream_turn(
        self,
        *,
        session_id: str,
        user_message: str,
        profile: BusinessProfileSnapshot,
        locale: Locale | None = None,
        explicit_or_request: BudgetAllocationRequest | None = None,
        chunk_size: int = 80,
        uploaded_file_bytes: bytes | None = None,
        uploaded_filename: str | None = None,
    ) -> AsyncIterator[StreamEvent]:
        """Yield Typed SSE `StreamEvent` objects ready for FastAPI `StreamingResponse`."""
        if (
            self._agent_runner is not None
            and self._agent_graph is not None
            and explicit_or_request is None
        ):
            import asyncio

            config = {"configurable": {"thread_id": session_id}}
            prev_memory: AgentMemory | None = None
            try:
                snapshot = await self._agent_graph.aget_state(config)
                if snapshot and isinstance(snapshot.values, dict):
                    maybe_mem = snapshot.values.get("agent_memory")
                    if isinstance(maybe_mem, AgentMemory):
                        prev_memory = maybe_mem
            except Exception:
                prev_memory = None

            queue: asyncio.Queue[StreamEvent | None] = asyncio.Queue()
            result_holder: list[Any] = []

            async def _producer() -> None:
                try:
                    assert self._agent_runner is not None
                    turn_res = await self._agent_runner._run_core(
                        session_id=session_id,
                        user_message=user_message,
                        profile=profile,
                        memory=prev_memory,
                        locale=locale,
                        uploaded_file_bytes=uploaded_file_bytes,
                        uploaded_filename=uploaded_filename,
                        event_queue=queue,
                        stream_tokens=True,
                    )
                    result_holder.append(turn_res)
                except Exception as exc:
                    queue.put_nowait(
                        StreamErrorEvent(
                            data=StreamErrorData(
                                code="AGENT_STREAM_ERROR",
                                stage="report",
                                retryable=False,
                                message_en=str(exc),
                                message_ar=f"حدث خطأ أثناء البث: {exc}",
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

            # Persist updated AgentMemory & profile back into the LangGraph checkpointer
            if result_holder:
                res = result_holder[0]
                with contextlib.suppress(Exception):
                    await self._agent_graph.aupdate_state(
                        config,
                        {
                            "session_id": session_id,
                            "business_id": res.profile.business_id,
                            "locale": res.locale,
                            "profile": res.profile,
                            "agent_memory": res.memory,
                            "final_response": res.final_response,
                            "financial_result": res.financial_result,
                            "or_result": res.or_result,
                            "game_result": res.game_result,
                            "coordination_result": res.coordination_result,
                            "selected_playbooks": res.selected_playbooks,
                            "trust_report": res.trust_report,
                            "report_payload": res.report_payload,
                            "agent_trace": res.agent_trace,
                            "agents_invoked": res.agents_invoked,
                        },
                    )
            return

        t0 = time.perf_counter()
        final_state = await self.run_turn(
            session_id=session_id,
            user_message=user_message,
            profile=profile,
            locale=locale,
            explicit_or_request=explicit_or_request,
            uploaded_file_bytes=uploaded_file_bytes,
            uploaded_filename=uploaded_filename,
        )

        # Hold `trust.verified`, `report.ready`, and final `report/completed` stage update
        # until after `text.delta` chunks per `docs/specs/sse_protocol.md`.
        pre_events: list[StreamEvent] = []
        post_events: list[StreamEvent] = []
        for ev in final_state.get("events", []):
            is_final_report_stage = (
                isinstance(ev, StageUpdateEvent)
                and ev.data.step == "report"
                and ev.data.status in {"completed", "failed"}
            )
            if isinstance(ev, (TrustVerifiedEvent, ReportReadyEvent)) or is_final_report_stage:
                post_events.append(ev)
            else:
                pre_events.append(ev)

        for ev in pre_events:
            yield ev

        text = final_state.get("final_response", "")
        for idx in range(0, len(text), chunk_size):
            yield TextDeltaEvent(data=TextDeltaData(delta=text[idx : idx + chunk_size]))

        for ev in post_events:
            yield ev

        latency_ms = int((time.perf_counter() - t0) * 1000)
        yield StreamDoneEvent(
            data=StreamDoneData(
                message_id=f"msg_{uuid4().hex[:8]}",
                latency_ms=latency_ms,
                report_ready=final_state.get("report_payload") is not None,
            )
        )
