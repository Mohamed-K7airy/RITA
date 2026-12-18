"""End-to-End 6-Stage Vertical Slice tests for `core/orchestrator`."""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from typing import TypeVar

import pytest
from pydantic import BaseModel

from core.contracts import (
    BusinessProfileSnapshot,
    Currency,
    EngineResultEvent,
    FactUnit,
    FinancialComputeRequest,
    FinancialComputeResult,
    Locale,
    OptimizationStatus,
    ORResultEvent,
    PipelineStage,
    PlanReadyEvent,
    ProfilePatchEvent,
    ReportReadyEvent,
    ResearchBundle,
    ResearchFinding,
    RetryPolicy,
    StageUpdateEvent,
    StreamDoneEvent,
    StreamErrorEvent,
    TextDeltaEvent,
    TrustVerifiedEvent,
)
from core.diagnostic import BilingualDiagnosticExtractor
from core.gateway import scrub_pii
from core.orchestrator import (
    FatalToolError,
    OrchestratorDependencies,
    RetryableToolError,
    RitaOrchestrator,
)
from core.orchestrator.tool_bridge import compute_baseline_financials
from core.playbooks import RuleBasedPlaybookSelector
from core.profile import PostgresCheckpointerFactory, VersionedProfileRepository
from core.research import BackgroundResearcherAgent, NicheResearchCache
from core.trust import DeterministicTrustVerifier

TModel = TypeVar("TModel", bound=BaseModel)


class _HallucinatingMockGateway:
    """Test double that deliberately invents a fake number."""

    def __init__(self, always_hallucinate: bool = False) -> None:
        self.calls = 0
        self.always_hallucinate = always_hallucinate

    def scrub_pii(self, text: str) -> str:
        return scrub_pii(text)

    async def complete_structured(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        response_model: type[TModel],
        locale: Locale = Locale.EN,
    ) -> TModel:
        raise NotImplementedError

    async def stream_text(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        locale: Locale = Locale.EN,
    ) -> AsyncIterator[str]:
        self.calls += 1
        if self.calls == 1 or self.always_hallucinate:
            yield "I guarantee you will make $999,999 next week!"
        else:
            yield "Follow the verified optimal allocation above to maximize profit."


class _FlakyFinancialEngine:
    """Fails once with RetryableToolError, then succeeds on attempt 2."""

    def __init__(self, *, fail_fatally: bool = False) -> None:
        self.calls = 0
        self.fail_fatally = fail_fatally

    def compute(self, request: FinancialComputeRequest) -> FinancialComputeResult:
        self.calls += 1
        if self.fail_fatally:
            raise FatalToolError("Corrupt financial parameters", code="BAD_FIN_INPUT")
        if self.calls == 1:
            raise RetryableToolError("Transient compute glitch", code="TEMP_ERR")
        return compute_baseline_financials(request)


def _cached_researcher() -> BackgroundResearcherAgent:
    cache = NicheResearchCache()
    now = datetime.now(UTC)
    cache.put(
        ResearchBundle(
            niche="ecommerce",
            market="EG",
            generated_at=now,
            expires_at=now + timedelta(days=5),
            sources_used=3,
            tokens_used=1200,
            token_budget=8000,
            findings=[
                ResearchFinding(
                    claim=f"Sourced insight {i}",
                    source_url=f"https://example.com/r{i}",
                    source_title=f"Report {i}",
                    source_date=date(2026, 10, 1),
                )
                for i in range(3)
            ],
        )
    )
    return BackgroundResearcherAgent(cache=cache)


@pytest.mark.asyncio
async def test_full_6_stage_pipeline_with_playbook_research_and_sse_ordering() -> None:
    orch = RitaOrchestrator(
        OrchestratorDependencies(
            profile_repo=VersionedProfileRepository(),
            extractor=BilingualDiagnosticExtractor(),
            playbook_selector=RuleBasedPlaybookSelector(),
            researcher=_cached_researcher(),
            trust_verifier=DeterministicTrustVerifier(),
            checkpointer_factory=PostgresCheckpointerFactory(),
        )
    )
    profile = BusinessProfileSnapshot(
        business_id="biz_6stage",
        niche="ecommerce",
        locale=Locale.AR,
        currency=Currency.EGP,
    )

    # Turn 1: Missing core facts -> intake -> diagnostic -> report (asks missing facts)
    s1 = await orch.run_turn(
        session_id="sess_6s",
        user_message="ميزانية الإعلانات 60000 جنيه، عايز أزود الربح.",
        profile=profile,
    )
    assert s1["or_result"] is None
    assert "avg_order_value" in s1["missing_facts"]
    assert "متوسط قيمة الطلب" in s1["final_response"]

    # Turn 2: Full facts including monthly_orders -> runs ALL 6 fixed stages + unlocks Playbook!
    events = [
        ev
        async for ev in orch.stream_turn(
            session_id="sess_6s",
            user_message=(
                "عدد الطلبات 260، متوسط الطلب 950 جنيه، تكلفة البضاعة 360 جنيه، "
                "الشحن 65 جنيه، نسبة المرتجعات 22%، وطاقة التجهيز 350 طلب شهريًا."
            ),
            profile=s1["profile"],
        )
    ]

    # Verify all 6 canonical stages ran in strict order
    completed_stages = [
        ev.data.step
        for ev in events
        if isinstance(ev, StageUpdateEvent) and ev.data.status == "completed"
    ]
    assert completed_stages == ["intake", "diagnostic", "compute", "optimize", "plan", "report"]

    # Verify all expected typed SSE events are emitted in protocol order
    event_types = [ev.event for ev in events]
    for required_ev in (
        "stage.update",
        "profile.patch",
        "engine.result",
        "or.result",
        "plan.ready",
        "text.delta",
        "trust.verified",
        "report.ready",
        "stream.done",
    ):
        assert required_ev in event_types

    last_text_idx = max(i for i, e in enumerate(events) if isinstance(e, TextDeltaEvent))
    trust_idx = next(i for i, e in enumerate(events) if isinstance(e, TrustVerifiedEvent))
    report_idx = next(i for i, e in enumerate(events) if isinstance(e, ReportReadyEvent))
    done_idx = next(i for i, e in enumerate(events) if isinstance(e, StreamDoneEvent))
    assert last_text_idx < trust_idx < report_idx < done_idx

    plan_ev = next(e for e in events if isinstance(e, PlanReadyEvent))
    assert len(plan_ev.data.playbooks) >= 1
    playbook_ids = [pb.playbook_id for pb in plan_ev.data.playbooks]
    assert "cod-whatsapp-confirmation" in playbook_ids
    assert plan_ev.data.research_bundle_id is not None

    trust_ev = events[trust_idx]
    assert isinstance(trust_ev, TrustVerifiedEvent)
    assert trust_ev.data.passed is True
    assert trust_ev.data.unverified_numbers == 0

    or_ev = next(e for e in events if isinstance(e, ORResultEvent))
    assert or_ev.data.status == OptimizationStatus.OPTIMAL.value
    assert any(isinstance(e, ProfilePatchEvent) for e in events)
    assert any(isinstance(e, EngineResultEvent) for e in events)


@pytest.mark.asyncio
async def test_playbook_missing_required_facts_surfaces_questions_instead_of_selecting() -> None:
    """When monthly_orders is missing, COD playbook is blocked and follow-up question appears."""
    orch = RitaOrchestrator(
        OrchestratorDependencies(
            extractor=BilingualDiagnosticExtractor(),
            playbook_selector=RuleBasedPlaybookSelector(),
            trust_verifier=DeterministicTrustVerifier(),
        )
    )
    profile = BusinessProfileSnapshot(
        business_id="biz_pb_missing",
        niche="ecommerce",
        currency=Currency.USD,
    )
    # Provide budget, AOV, COGS, return rate — intentionally omit `monthly_orders`
    state = await orch.run_turn(
        session_id="sess_pb_missing",
        user_message="Budget is 3000 USD, AOV is 60 USD, COGS is 22 USD, return rate is 22%.",
        profile=profile,
    )
    selected_ids = [pb.id for pb in state["selected_playbooks"]]
    assert "cod-whatsapp-confirmation" not in selected_ids
    assert state["playbook_selection"] is not None
    assert "monthly_orders" in state["playbook_selection"].missing_required_facts
    assert "monthly_orders" in state["final_response"]
    assert state["trust_report"] is not None
    assert state["trust_report"].passed is True


@pytest.mark.asyncio
async def test_tool_retry_recovers_from_transient_error_and_fatal_error_emits_stream_error() -> (
    None
):
    # 1. Retryable transient error succeeds on attempt 2 and records attempts=2 in tool_trace
    flaky = _FlakyFinancialEngine(fail_fatally=False)
    orch = RitaOrchestrator(
        OrchestratorDependencies(
            financial_engine=flaky,
            retry_policies={
                PipelineStage.COMPUTE: RetryPolicy(max_attempts=3, initial_delay_ms=1),
            },
        )
    )
    profile = BusinessProfileSnapshot(business_id="biz_retry", currency=Currency.USD)
    state = await orch.run_turn(
        session_id="sess_retry",
        user_message="Budget is 2500 USD, AOV is 60 USD, COGS is 20 USD.",
        profile=profile,
    )
    assert flaky.calls == 2
    assert state["financial_result"] is not None
    assert state["report_payload"] is not None
    compute_trace = next(
        t for t in state["report_payload"].tool_trace if t["tool_name"] == "engine.compute"
    )
    assert compute_trace["attempts"] == 2
    assert compute_trace["status"] == "ok"

    # 2. Fatal error stops immediately (1 attempt), emits stream.error, never guesses numbers
    fatal_engine = _FlakyFinancialEngine(fail_fatally=True)
    orch_fatal = RitaOrchestrator(OrchestratorDependencies(financial_engine=fatal_engine))
    events = [
        ev
        async for ev in orch_fatal.stream_turn(
            session_id="sess_fatal",
            user_message="Budget is 2500 USD, AOV is 60 USD, COGS is 20 USD.",
            profile=profile,
        )
    ]
    assert fatal_engine.calls == 1
    err_events = [ev for ev in events if isinstance(ev, StreamErrorEvent)]
    assert len(err_events) == 1
    assert err_events[0].data.code == "BAD_FIN_INPUT"
    done_ev = next(ev for ev in events if isinstance(ev, StreamDoneEvent))
    assert done_ev.data.report_ready is False


@pytest.mark.asyncio
async def test_pii_is_scrubbed_and_trust_gate_recovers_from_llm_hallucination() -> None:
    mock_gw = _HallucinatingMockGateway(always_hallucinate=True)
    orch = RitaOrchestrator(
        OrchestratorDependencies(
            gateway=mock_gw,
            trust_verifier=DeterministicTrustVerifier(),
            use_llm_for_synthesis=True,
        )
    )
    profile = BusinessProfileSnapshot(business_id="biz_trust", currency=Currency.USD)
    state = await orch.run_turn(
        session_id="sess_trust",
        user_message=(
            "Email me at boss@shop.com or +201012345678. "
            "Budget is 3000 USD, AOV is 60 USD, COGS is 22 USD, shipping 5 USD."
        ),
        profile=profile,
    )
    assert "boss@shop.com" not in state["sanitized_message"]
    assert mock_gw.calls == 2
    assert "999,999" not in state["final_response"]
    assert state["trust_report"] is not None
    assert state["trust_report"].passed is True
    assert state["trust_report"].unverified_numbers == 0
    assert state["report_payload"] is not None
    assert FactUnit.CURRENCY.value == "currency"


@pytest.mark.asyncio
async def test_orchestrator_uses_core_engine_and_feeds_core_reports() -> None:
    from core.contracts import BilingualText
    from core.engine import ENGINE_VERSION
    from core.orchestrator.factory import build_offline_orchestrator
    from core.reports import build_document, render_html

    orch = build_offline_orchestrator()
    profile = BusinessProfileSnapshot(
        business_id="biz_report_pipe",
        name="متجر النور",
        niche="ecommerce",
        locale=Locale.AR,
        currency=Currency.EGP,
    )
    state = await orch.run_turn(
        session_id="sess_report_pipe",
        user_message=(
            "ميزانية الإعلانات 5000 جنيه، عدد الطلبات 100، متوسط الطلب 500 جنيه، "
            "تكلفة البضاعة 200 جنيه، الشحن 50 جنيه، نسبة المرتجعات 20%."
        ),
        profile=profile,
    )
    payload = state["report_payload"]
    assert payload is not None
    assert payload.financial_result is not None
    assert payload.financial_result.engine_version == ENGINE_VERSION
    assert payload.financial_result.sensitivity is not None
    assert len(payload.financial_result.sensitivity.cells) == 25
    assert "engine:monthly_revenue" in payload.financial_result.sources

    net_margin = f"{payload.financial_result.net_margin_per_order:,.2f} EGP"
    doc = build_document(
        payload,
        summary=BilingualText(
            en=f"Net margin per order is {net_margin}.",
            ar=f"صافي هامش الطلب هو {net_margin}.",
        ),
        country_code="EG",
    )
    html_ar = render_html(doc, Locale.AR)
    assert "مصر" in html_ar
    assert net_margin in html_ar
