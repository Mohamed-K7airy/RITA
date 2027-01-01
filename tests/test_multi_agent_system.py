"""End-to-End Tests for Rita's 7-Agent Multi-Agent System + Game Theory."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from apps.api.main import create_app
from core.contracts import (
    AgentStepEvent,
    BusinessProfileSnapshot,
    Currency,
    EngineResultEvent,
    Fact,
    FactUnit,
    LLMStreamChunk,
    LLMToolResponse,
    Locale,
    ORResultEvent,
    PlanReadyEvent,
    ProfilePatchEvent,
    ProvenanceType,
    ReasoningEffort,
    ReportReadyEvent,
    StreamDoneEvent,
    TextDeltaEvent,
    ToolCallSpec,
    TrustVerifiedEvent,
)
from core.gateway import scrub_pii
from core.orchestrator import (
    AgentRole,
    GuardrailConfig,
    build_multi_agent_orchestrator,
)


@pytest.fixture(autouse=True)
def _isolate_database_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("RITA_DATABASE_URL", raising=False)


class _RoleScriptedLLM:
    """Deterministic `AgentLLMProtocol` test double recording every call."""

    def __init__(self, script: list[LLMToolResponse]) -> None:
        self._script = list(script)
        self.calls: list[dict[str, Any]] = []

    def scrub_pii(self, text: str) -> str:
        return scrub_pii(text)

    async def chat_with_tools(
        self,
        *,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        reasoning_effort: ReasoningEffort = "medium",
        max_tokens: int | None = None,
        locale: Locale = Locale.EN,
    ) -> LLMToolResponse:
        self.calls.append(
            {
                "messages": messages,
                "tools": tools,
                "reasoning_effort": reasoning_effort,
                "max_tokens": max_tokens,
                "locale": locale,
            }
        )
        assert self._script, f"_RoleScriptedLLM ran out of responses after {len(self.calls)} calls"
        return self._script.pop(0)

    async def stream_chat_with_tools(
        self,
        *,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        reasoning_effort: ReasoningEffort = "medium",
        max_tokens: int | None = None,
        locale: Locale = Locale.EN,
    ) -> AsyncIterator[LLMStreamChunk]:
        resp = await self.chat_with_tools(
            messages=messages,
            tools=tools,
            reasoning_effort=reasoning_effort,
            max_tokens=max_tokens,
            locale=locale,
        )
        if resp.content and not resp.has_tool_calls:
            for i in range(0, len(resp.content), 9):
                yield LLMStreamChunk(delta=resp.content[i : i + 9], done=False)
        yield LLMStreamChunk(delta="", done=True, response=resp)


def test_multi_agent_roster_tool_scoping_and_api_capabilities() -> None:
    dummy_llm = _RoleScriptedLLM([])
    orch = build_multi_agent_orchestrator(agent_llm=dummy_llm)

    assert orch.agent_mode == "multi_agent"
    assert orch.agent_roster == [
        "supervisor",
        "diagnostic",
        "data_analyst",
        "or_strategist",
        "competitor_strategist",
        "research_playbook",
        "critic",
    ]
    assert len(orch.agent_roster) == 7

    runner = orch._agent_runner
    assert runner is not None
    # Verify strict tool scoping per specialist
    diag_tools = set(runner.specialists[AgentRole.DIAGNOSTIC].tool_registry.names())
    assert "save_business_facts" in diag_tools
    assert "run_optimization" not in diag_tools
    assert "simulate_competitor_response" not in diag_tools

    comp_tools = set(runner.specialists[AgentRole.COMPETITOR_STRATEGIST].tool_registry.names())
    assert "simulate_competitor_response" in comp_tools
    assert "save_business_facts" not in comp_tools
    assert "run_optimization" not in comp_tools

    or_tools = set(runner.specialists[AgentRole.OR_STRATEGIST].tool_registry.names())
    assert or_tools == {
        "run_optimization",
        "compare_scenarios",
        "inspect_last_result",
        "think_deeper",
    }

    # Verify API /health and /v1/capabilities report multi-agent roster + game theory
    app = create_app(orchestrator=orch, service_token="tok")
    client = TestClient(app)
    health = client.get("/health").json()
    assert health["agentMode"] == "multi_agent"
    assert len(health["agentRoster"]) == 7
    assert "stackelberg_price_leadership" in health["gameTheoryModels"]

    caps = client.get("/v1/capabilities", headers={"Authorization": "Bearer tok"}).json()
    assert caps["multiAgent"]["mode"] == "multi_agent"
    assert len(caps["multiAgent"]["roster"]) == 7
    assert caps["gameTheoryModels"][0]["name"] == "stackelberg_price_leadership"


@pytest.mark.asyncio
async def test_multi_agent_fast_path_greeting_uses_zero_delegations() -> None:
    sup_llm = _RoleScriptedLLM(
        [
            LLMToolResponse(
                content="أهلًا بيك! أنا ريتا وفريق الوكلاء جاهز نساعدك في قرارات مشروعك.",
                prompt_tokens=200,
                completion_tokens=25,
            )
        ]
    )
    critic_llm = _RoleScriptedLLM([])  # Must NOT be called on fast-path greetings

    orch = build_multi_agent_orchestrator(
        agent_llm=sup_llm,
        critic_llm=critic_llm,
        enable_llm_critic=True,
    )
    profile = BusinessProfileSnapshot(
        business_id="biz_ma_greet",
        locale=Locale.AR,
        currency=Currency.EGP,
    )
    res = await orch.run_turn(
        session_id="sess_ma_greet",
        user_message="ازيك يا ريتا",
        profile=profile,
    )
    assert res["steps_taken"] == 1
    assert res["agents_invoked"] == ["supervisor", "critic"]
    assert res["tool_trace"] == []
    assert len(critic_llm.calls) == 0
    assert res["trust_report"] is not None and res["trust_report"].passed is True


@pytest.mark.asyncio
async def test_multi_agent_parallel_delegation_or_plus_stackelberg_streaming() -> None:
    """Full 7-agent collaboration: Supervisor -> 5 Specialists (OR + Game Theory) -> Critic."""
    sup_llm = _RoleScriptedLLM(
        [
            # Step 1: Supervisor delegates to all 5 specialists in one batch
            LLMToolResponse(
                tool_calls=[
                    ToolCallSpec(
                        id="d1",
                        name="delegate_to_agent",
                        arguments={
                            "agent": "diagnostic",
                            "task": (
                                "Save AOV=950, COGS=360, budget=20000, COD returns=22%, "
                                "orders=260."
                            ),
                            "reason": "Persist explicit user metrics before downstream analysis.",
                        },
                    ),
                    ToolCallSpec(
                        id="d2",
                        name="delegate_to_agent",
                        arguments={
                            "agent": "data_analyst",
                            "task": "Compute unit economics on the saved metrics.",
                            "reason": "Need verified margin per order and break-even metrics.",
                        },
                    ),
                    ToolCallSpec(
                        id="d3",
                        name="delegate_to_agent",
                        arguments={
                            "agent": "or_strategist",
                            "task": "Run budget_allocation optimization.",
                            "reason": "Find optimal channel split for the 20,000 EGP ad budget.",
                        },
                    ),
                    ToolCallSpec(
                        id="d4",
                        name="delegate_to_agent",
                        arguments={
                            "agent": "competitor_strategist",
                            "task": (
                                "Run Stackelberg game against main competitor priced at 850 EGP."
                            ),
                            "reason": (
                                "User asked whether to cut price vs rival selling at 850 EGP."
                            ),
                        },
                    ),
                    ToolCallSpec(
                        id="d5",
                        name="delegate_to_agent",
                        arguments={
                            "agent": "research_playbook",
                            "task": "Find relevant COD/ecommerce playbooks.",
                            "reason": "Ground action plan in verified playbooks.",
                        },
                    ),
                ],
                prompt_tokens=450,
                completion_tokens=150,
            ),
            # Step 2: Supervisor synthesizes final Arabic executive answer using verified slots
            LLMToolResponse(
                content=(
                    "بناءً على تحليل فريق ريتا:\n"
                    "- صافي هامش الطلب: [[engine.net_margin_per_order]].\n"
                    "- توزيع الميزانية (OR): الربح الأمثل [[or.optimal_profit]] "
                    "بنسبة تحسّن [[or.uplift_pct]].\n"
                    "- تسعير المنافسين (Stackelberg): السعر المقترح "
                    "[[game.stackelberg.leader_price]] مع رد متوقع للمنافس عند "
                    "[[game.stackelberg.follower_price]] وربح "
                    "[[game.stackelberg.leader_profit]] (مع افتراض مرونة سعرية مرجعية).\n"
                    "الخطوات القادمة:\n"
                    "1. فعّل تأكيد طلبات COD عبر واتساب.\n"
                    "2. طبّق توزيع الميزانية الأمثل.\n"
                    "3. اختبر السعر الجديد وراقب رد المنافس."
                ),
                prompt_tokens=900,
                completion_tokens=140,
            ),
        ]
    )

    specialist_llms = {
        AgentRole.DIAGNOSTIC: _RoleScriptedLLM(
            [
                LLMToolResponse(
                    tool_calls=[
                        ToolCallSpec(
                            id="diag_1",
                            name="save_business_facts",
                            arguments={
                                "reason": "Save user-stated metrics.",
                                "facts": [
                                    {
                                        "key": "avg_order_value",
                                        "value": 950,
                                        "evidence_quote": "الأوردر 950",
                                    },
                                    {
                                        "key": "cogs_per_order",
                                        "value": 360,
                                        "evidence_quote": "البضاعة 360",
                                    },
                                    {
                                        "key": "monthly_ad_budget",
                                        "value": 20000,
                                        "evidence_quote": "إعلانات 20000",
                                    },
                                    {
                                        "key": "cod_return_rate",
                                        "value": 22,
                                        "evidence_quote": "مرتجعات 22%",
                                    },
                                    {
                                        "key": "monthly_orders",
                                        "value": 260,
                                        "evidence_quote": "الطلبات 260",
                                    },
                                ],
                            },
                        )
                    ]
                ),
                LLMToolResponse(
                    content=(
                        "Saved profile facts: [[profile.avg_order_value]], "
                        "[[profile.cogs_per_order]]."
                    )
                ),
            ]
        ),
        AgentRole.DATA_ANALYST: _RoleScriptedLLM(
            [
                LLMToolResponse(
                    tool_calls=[
                        ToolCallSpec(
                            id="data_1",
                            name="compute_unit_economics",
                            arguments={"reason": "Compute verified unit economics."},
                        )
                    ]
                ),
                LLMToolResponse(content="Net margin per order: [[engine.net_margin_per_order]]."),
            ]
        ),
        AgentRole.OR_STRATEGIST: _RoleScriptedLLM(
            [
                LLMToolResponse(
                    tool_calls=[
                        ToolCallSpec(
                            id="or_1",
                            name="run_optimization",
                            arguments={
                                "reason": "Solve budget allocation LP.",
                                "model": "budget_allocation",
                            },
                        )
                    ]
                ),
                LLMToolResponse(
                    content="Optimal profit [[or.optimal_profit]] (uplift [[or.uplift_pct]])."
                ),
            ]
        ),
        AgentRole.COMPETITOR_STRATEGIST: _RoleScriptedLLM(
            [
                LLMToolResponse(
                    tool_calls=[
                        ToolCallSpec(
                            id="gt_1",
                            name="simulate_competitor_response",
                            arguments={
                                "reason": (
                                    "Model Stackelberg leader-follower pricing vs 850 EGP rival."
                                ),
                                "competitor_price": 850.0,
                                "competitor_label": "المنافس الرئيسي",
                            },
                        )
                    ]
                ),
                LLMToolResponse(
                    content=(
                        "Stackelberg price [[game.stackelberg.leader_price]], "
                        "competitor reply [[game.stackelberg.follower_price]], "
                        "profit [[game.stackelberg.leader_profit]]. Benchmark elasticities assumed."
                    )
                ),
            ]
        ),
        AgentRole.RESEARCH_PLAYBOOK: _RoleScriptedLLM(
            [
                LLMToolResponse(
                    tool_calls=[
                        ToolCallSpec(
                            id="pb_1",
                            name="find_playbooks",
                            arguments={"reason": "Select playbooks for COD returns."},
                        )
                    ]
                ),
                LLMToolResponse(content="Selected COD confirmation playbook."),
            ]
        ),
    }

    critic_llm = _RoleScriptedLLM(
        [
            LLMToolResponse(
                content=json.dumps({"approved": True, "issues": [], "feedback": ""}),
                prompt_tokens=300,
                completion_tokens=20,
            )
        ]
    )

    orch = build_multi_agent_orchestrator(
        agent_llm=sup_llm,
        specialist_llms=specialist_llms,
        critic_llm=critic_llm,
        enable_llm_critic=True,
    )
    profile = BusinessProfileSnapshot(
        business_id="biz_ma_full",
        niche="ecommerce",
        locale=Locale.AR,
        currency=Currency.EGP,
    )

    events = [
        ev
        async for ev in orch.stream_turn(
            session_id="sess_ma_full",
            user_message=(
                "الأوردر 950 والبضاعة 360 وإعلانات 20000 ومرتجعات 22% والطلبات 260، "
                "والمنافس بيبيع بـ 850؛ أوزع الميزانية إزاي وأسعّر بكام؟"
            ),
            profile=profile,
        )
    ]

    event_types = {e.event for e in events}
    for required in (
        "agent.step",
        "profile.patch",
        "engine.result",
        "or.result",
        "plan.ready",
        "text.delta",
        "trust.verified",
        "report.ready",
        "stream.done",
    ):
        assert required in event_types, f"Missing SSE event: {required}"

    # Every single one of the 7 agent roles emitted live agent.step events
    step_roles = {e.data.agent_role for e in events if isinstance(e, AgentStepEvent)}
    assert step_roles == {
        "supervisor",
        "diagnostic",
        "data_analyst",
        "or_strategist",
        "competitor_strategist",
        "research_playbook",
        "critic",
    }

    assert any(isinstance(e, ProfilePatchEvent) for e in events)
    assert any(isinstance(e, EngineResultEvent) for e in events)
    assert any(isinstance(e, ORResultEvent) for e in events)
    assert any(isinstance(e, PlanReadyEvent) for e in events)
    assert any(isinstance(e, ReportReadyEvent) for e in events)

    streamed_text = "".join(e.data.delta for e in events if isinstance(e, TextDeltaEvent))
    assert "[[" not in streamed_text
    assert "EGP" in streamed_text
    assert "%" in streamed_text

    trust_ev = next(e for e in events if isinstance(e, TrustVerifiedEvent))
    assert trust_ev.data.passed is True
    assert trust_ev.data.unverified_numbers == 0
    done_ev = next(e for e in events if isinstance(e, StreamDoneEvent))
    assert done_ev.data.report_ready is True
    assert len(critic_llm.calls) == 1


@pytest.mark.asyncio
async def test_critic_rejects_missing_assumptions_and_triggers_revision() -> None:
    """Critic Agent catches omitted Stackelberg assumptions and forces a high-reasoning revision."""
    sup_llm = _RoleScriptedLLM(
        [
            LLMToolResponse(
                tool_calls=[
                    ToolCallSpec(
                        id="s1",
                        name="delegate_to_agent",
                        arguments={
                            "agent": "competitor_strategist",
                            "task": "Simulate Stackelberg pricing vs rival at 900 EGP.",
                            "reason": "Need equilibrium price against rival.",
                        },
                    )
                ]
            ),
            # Draft 1: omits benchmark elasticity disclosure -> Critic rejects
            LLMToolResponse(
                content=(
                    "Set your price to [[game.stackelberg.leader_price]]; "
                    "your rival will reply at [[game.stackelberg.follower_price]]."
                )
            ),
            # Draft 2 (after Critic feedback & high reasoning): includes assumption disclosure
            LLMToolResponse(
                content=(
                    "Under the Stackelberg pricing game (assuming benchmark price elasticities), "
                    "set your price to [[game.stackelberg.leader_price]]. "
                    "Your competitor's expected best response is "
                    "[[game.stackelberg.follower_price]], "
                    "yielding [[game.stackelberg.leader_profit]] monthly profit."
                )
            ),
        ]
    )

    comp_llm = _RoleScriptedLLM(
        [
            LLMToolResponse(
                tool_calls=[
                    ToolCallSpec(
                        id="c1",
                        name="simulate_competitor_response",
                        arguments={
                            "reason": "Solve Stackelberg game vs 900 EGP rival.",
                            "competitor_price": 900.0,
                        },
                    )
                ]
            ),
            LLMToolResponse(
                content=(
                    "Stackelberg leader price [[game.stackelberg.leader_price]] "
                    "(benchmark elasticities used)."
                )
            ),
        ]
    )

    critic_llm = _RoleScriptedLLM(
        [
            LLMToolResponse(
                content=json.dumps(
                    {
                        "approved": False,
                        "issues": ["Omitted Stackelberg benchmark elasticity assumptions."],
                        "feedback": "Disclose that benchmark price elasticities were assumed.",
                    }
                )
            ),
            LLMToolResponse(
                content=json.dumps({"approved": True, "issues": [], "feedback": ""})
            ),
        ]
    )

    orch = build_multi_agent_orchestrator(
        agent_llm=sup_llm,
        specialist_llms={AgentRole.COMPETITOR_STRATEGIST: comp_llm},
        critic_llm=critic_llm,
        enable_llm_critic=True,
        guardrail_config=GuardrailConfig(max_trust_retries=1),
    )

    profile = BusinessProfileSnapshot(
        business_id="biz_ma_critic",
        locale=Locale.EN,
        currency=Currency.EGP,
    ).upsert_facts(
        [
            Fact(
                business_id="biz_ma_critic",
                key="avg_order_value",
                value=950.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="seed",
            ),
            Fact(
                business_id="biz_ma_critic",
                key="cogs_per_order",
                value=360.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="seed",
            ),
            Fact(
                business_id="biz_ma_critic",
                key="monthly_orders",
                value=260.0,
                unit=FactUnit.COUNT,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="seed",
            ),
        ]
    )

    res = await orch.run_turn(
        session_id="sess_ma_critic",
        user_message="My competitor sells for 900 EGP. What price should I set?",
        profile=profile,
    )
    assert len(critic_llm.calls) == 2
    assert res["reasoning_effort_peak"] == "high"
    assert sup_llm.calls[-1]["reasoning_effort"] == "high"
    assert "benchmark price elasticities" in res["final_response"].lower()
    assert res["game_result"] is not None
    assert res["trust_report"] is not None and res["trust_report"].passed is True


@pytest.mark.asyncio
async def test_competitor_strategist_refuses_to_guess_missing_competitor_price() -> None:
    sup_llm = _RoleScriptedLLM(
        [
            LLMToolResponse(
                tool_calls=[
                    ToolCallSpec(
                        id="m1",
                        name="delegate_to_agent",
                        arguments={
                            "agent": "competitor_strategist",
                            "task": "Simulate competitor price reaction.",
                            "reason": "User asked about cutting prices vs competitors.",
                        },
                    )
                ]
            ),
            LLMToolResponse(
                tool_calls=[
                    ToolCallSpec(
                        id="m2",
                        name="ask_user",
                        arguments={
                            "reason": "Competitor price is missing; must ask without guessing.",
                            "message": (
                                "علشان أحسب رد فعل المنافس بدقة، "
                                "المنافس الأساسي بيبيع نفس المنتج بكام تقريبًا؟"
                            ),
                            "awaiting_facts": [],
                            "pending_goal": "competitive_pricing",
                        },
                    )
                ]
            ),
        ]
    )
    comp_llm = _RoleScriptedLLM(
        [
            LLMToolResponse(
                tool_calls=[
                    ToolCallSpec(
                        id="cm1",
                        name="simulate_competitor_response",
                        arguments={"reason": "Check if we have competitor price."},
                    )
                ]
            ),
            LLMToolResponse(
                content=(
                    "Missing competitor_price. Please ask the user for the competitor's "
                    "current selling price."
                )
            ),
        ]
    )

    orch = build_multi_agent_orchestrator(
        agent_llm=sup_llm,
        specialist_llms={AgentRole.COMPETITOR_STRATEGIST: comp_llm},
        enable_llm_critic=False,
    )
    profile = BusinessProfileSnapshot(
        business_id="biz_ma_missing",
        locale=Locale.AR,
        currency=Currency.EGP,
    ).upsert_facts(
        [
            Fact(
                business_id="biz_ma_missing",
                key="avg_order_value",
                value=950.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="seed",
            ),
            Fact(
                business_id="biz_ma_missing",
                key="cogs_per_order",
                value=360.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="seed",
            ),
            Fact(
                business_id="biz_ma_missing",
                key="monthly_orders",
                value=260.0,
                unit=FactUnit.COUNT,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="seed",
            ),
        ]
    )

    res = await orch.run_turn(
        session_id="sess_ma_missing",
        user_message="هل أنزل السعر علشان أنافس في السوق؟",
        profile=profile,
    )
    assert res["game_result"] is None
    assert "المنافس" in res["final_response"]
    assert res["agent_memory"].pending_goal == "competitive_pricing"
    assert res["trust_report"] is not None and res["trust_report"].passed is True


@pytest.mark.asyncio
async def test_supervisor_multi_follower_stackelberg_and_critic_minimax_gate() -> None:
    """Supervisor runs Multi-Follower Stackelberg coordination; Critic catches false safety."""
    sup_llm = _RoleScriptedLLM(
        [
            LLMToolResponse(
                tool_calls=[
                    ToolCallSpec(
                        id="coord_1",
                        name="coordinate_team_stackelberg",
                        arguments={
                            "reason": (
                                "Reconcile growth, cash flow, competitor pricing, and COD "
                                "specialists via Multi-Follower Stackelberg Backward Induction."
                            ),
                            "competitor_price": 820.0,
                            "tie_breaking": "pessimistic",
                        },
                    )
                ]
            ),
            # Draft 1 falsely claims zero risk despite a negative Minimax worst-case shock!
            LLMToolResponse(
                content=(
                    "السياسة المثلى تحقق [[coord.coordinated_profit]] ومفيش أي مخاطرة خالص."
                )
            ),
            # Draft 2 (after deterministic Critic Minimax rejection & high-reasoning retry):
            LLMToolResponse(
                content=(
                    "بناءً على نموذج ستاكلبرج متعدد التابعين (Backward Induction): "
                    "الربح الشهري المنسّق هو [[coord.coordinated_profit]] "
                    "(تحسّن [[coord.profit_uplift_pct]])، مع تنبيه مهم من فحص Minimax "
                    "أن أسوأ سيناريو للسوق يصل إلى [[coord.minimax.worst_case_profit]]."
                )
            ),
        ]
    )

    critic_llm = _RoleScriptedLLM(
        [
            LLMToolResponse(
                content=json.dumps({"approved": True, "issues": [], "feedback": ""})
            )
        ]
    )

    orch = build_multi_agent_orchestrator(
        agent_llm=sup_llm,
        critic_llm=critic_llm,
        enable_llm_critic=True,
        guardrail_config=GuardrailConfig(max_trust_retries=1),
    )

    # Low-margin + high-fixed-cost profile so worst-case Minimax shock goes negative
    profile = BusinessProfileSnapshot(
        business_id="biz_ma_mfs",
        niche="ecommerce",
        locale=Locale.AR,
        currency=Currency.EGP,
    ).upsert_facts(
        [
            Fact(
                business_id="biz_ma_mfs",
                key="avg_order_value",
                value=950.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="seed",
            ),
            Fact(
                business_id="biz_ma_mfs",
                key="cogs_per_order",
                value=620.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="seed",
            ),
            Fact(
                business_id="biz_ma_mfs",
                key="monthly_orders",
                value=260.0,
                unit=FactUnit.COUNT,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="seed",
            ),
            Fact(
                business_id="biz_ma_mfs",
                key="monthly_ad_budget",
                value=25000.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="seed",
            ),
            Fact(
                business_id="biz_ma_mfs",
                key="cod_return_rate",
                value=0.25,
                unit=FactUnit.RATIO,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="seed",
            ),
            Fact(
                business_id="biz_ma_mfs",
                key="fixed_monthly_costs",
                value=30000.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="seed",
            ),
        ]
    )

    res = await orch.run_turn(
        session_id="sess_ma_mfs",
        user_message="وفّقي بين قرارات الفريق كله بنظرية الألعاب علشان أعرف السياسة الصح.",
        profile=profile,
    )
    assert res["coordination_result"] is not None
    assert res["coordination_result"].minimax_audit.safety_passed is False
    # Deterministic Critic Minimax gate caught Draft 1 -> escalated Supervisor to high reasoning
    assert res["reasoning_effort_peak"] == "high"
    assert sup_llm.calls[-1]["reasoning_effort"] == "high"
    assert "مفيش أي مخاطرة" not in res["final_response"]
    assert "Minimax" in res["final_response"]
    assert "[[" not in res["final_response"]
    assert res["trust_report"] is not None and res["trust_report"].passed is True
    assert res["report_payload"] is not None
    assert res["report_payload"].coordination_result is not None


def test_api_default_orchestrator_auto_enables_multi_agent_with_llm_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from apps.api.main import _build_default_orchestrator

    for key in (
        "RITA_USE_MULTI_AGENT",
        "RITA_USE_AUTONOMOUS_AGENT",
        "GROQ_API_KEY",
        "CEREBRAS_API_KEY",
        "GEMINI_API_KEY",
        "OPENAI_API_KEY",
        "ANTHROPIC_API_KEY",
    ):
        monkeypatch.delenv(key, raising=False)

    # Without any LLM key -> safe offline pipeline
    assert _build_default_orchestrator().agent_mode == "pipeline"

    # With any LLM key configured -> auto-enables 7-agent Multi-Agent mode!
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test_dummy")
    orch = _build_default_orchestrator()
    assert orch.agent_mode == "multi_agent"
    assert len(orch.agent_roster) == 7

    # Explicit opt-out still respected
    monkeypatch.setenv("RITA_USE_MULTI_AGENT", "false")
    assert _build_default_orchestrator().agent_mode == "pipeline"
