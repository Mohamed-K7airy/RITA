"""End-to-End Autonomous Rita Agent Tests (`tests/test_agent_loop.py`).

Covers:
  1. `LiteLLMGateway.chat_with_tools` & `stream_chat_with_tools` (`gpt-oss-120b`,
     `reasoning_effort`, `cached_tokens`, `reasoning_tokens`, PII scrubbing, fallback).
  2. Full 6-turn Egyptian Arabic conversational trajectory via `build_production_agent()`:
     - Turn 1: Greeting (0 tools, 1 step, fast)
     - Turn 2: Partial info -> `save_business_facts` + `check_readiness` + terminal `ask_user`
     - Turn 3: Follow-up reply -> `save_business_facts` -> parallel `compute` + `run_optimization`
               + `find_playbooks` -> live streaming SSE (`agent.step`, `or.result`, `text.delta`
               with `[[slot]]` substitution, `trust.verified`, `report.ready`, `stream.done`)
     - Turn 4: Follow-up question -> `inspect_last_result` (no solver recomputation!)
     - Turn 5: What-if simulation -> `compare_scenarios` (does NOT overwrite Living Profile!)
     - Turn 6: Infeasible profit target -> auto-escalates `reasoning_effort` to `high`!
  3. Trust Gate hallucination detection, `high`-reasoning retry, and deterministic fallback.
  4. Real Excel sales file ingestion (`sample_clothing_store.xlsx`) via `analyze_sales_file`.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest

from core.contracts import (
    AgentLLMProtocol,
    AgentStepEvent,
    BusinessProfileSnapshot,
    Currency,
    EngineResultEvent,
    LLMStreamChunk,
    LLMToolResponse,
    Locale,
    OptimizationStatus,
    ORResultEvent,
    PlanReadyEvent,
    ProfilePatchEvent,
    ReasoningEffort,
    ReportReadyEvent,
    StreamDoneEvent,
    TextDeltaEvent,
    ToolCallSpec,
    TrustVerifiedEvent,
)
from core.gateway import CostTracker, GatewayConfig, LiteLLMGateway, scrub_pii
from core.orchestrator import GuardrailConfig, build_production_agent

FIXTURES_DIR = Path(__file__).parent / "fixtures"


@pytest.fixture(autouse=True)
def _isolate_database_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep offline unit tests isolated from any live `.env` Postgres DSN."""
    monkeypatch.delenv("RITA_DATABASE_URL", raising=False)


class _ScriptedAgentLLM:
    """Deterministic scripted `AgentLLMProtocol` test double recording every call."""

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
        assert self._script, "ScriptedAgentLLM ran out of scripted responses!"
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
            # Emit tiny chunks to stress-test `SlotStreamRenderer` across boundaries
            text = resp.content
            for i in range(0, len(text), 7):
                yield LLMStreamChunk(delta=text[i : i + 7], done=False)
        yield LLMStreamChunk(delta="", done=True, response=resp)


# ---------------------------------------------------------------------------
# 1. Gateway Tool Calling + Reasoning Effort + Prompt Cache Token Tracking
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_gateway_chat_and_stream_with_tools_gpt_oss_120b() -> None:
    captured: list[dict[str, Any]] = []

    async def fake_acompletion(**kwargs: Any) -> Any:
        captured.append(kwargs)
        if kwargs.get("stream"):
            async def _gen() -> AsyncIterator[dict[str, Any]]:
                yield {
                    "choices": [
                        {
                            "delta": {
                                "tool_calls": [
                                    {
                                        "index": 0,
                                        "id": "call_s1",
                                        "function": {"name": "check_", "arguments": '{"goal":'},
                                    }
                                ]
                            }
                        }
                    ]
                }
                yield {
                    "choices": [
                        {
                            "delta": {
                                "tool_calls": [
                                    {
                                        "index": 0,
                                        "function": {
                                            "name": "readiness",
                                            "arguments": (
                                                ' "budget_allocation", '
                                                '"reason": "Need to verify inputs"}'
                                            ),
                                        },
                                    }
                                ]
                            },
                            "finish_reason": "tool_calls",
                        }
                    ]
                }
                yield {
                    "choices": [],
                    "usage": {
                        "prompt_tokens": 500,
                        "completion_tokens": 45,
                        "prompt_tokens_details": {"cached_tokens": 380},
                        "completion_tokens_details": {"reasoning_tokens": 120},
                    },
                }

            return _gen()

        return {
            "choices": [
                {
                    "finish_reason": "tool_calls",
                    "message": {
                        "content": "",
                        "tool_calls": [
                            {
                                "id": "call_1",
                                "function": {
                                    "name": "compute_unit_economics",
                                    "arguments": '{"reason": "Verify margin before advising"}',
                                },
                            }
                        ],
                    },
                }
            ],
            "usage": {
                "prompt_tokens": 600,
                "completion_tokens": 60,
                "prompt_tokens_details": {"cached_tokens": 450},
                "completion_tokens_details": {"reasoning_tokens": 90},
            },
        }

    cfg = GatewayConfig(
        primary_model="groq/openai/gpt-oss-120b",
        fallback_models=["cerebras/gpt-oss-120b"],
    )
    tracker = CostTracker()
    gw = LiteLLMGateway(config=cfg, cost_tracker=tracker, acompletion_fn=fake_acompletion)
    assert isinstance(gw, AgentLLMProtocol)

    resp = await gw.chat_with_tools(
        messages=[{"role": "user", "content": "رقمي 01012345678 عايز أحسب الهامش"}],
        tools=[{"type": "function", "function": {"name": "compute_unit_economics"}}],
        reasoning_effort="high",
    )
    assert resp.has_tool_calls
    assert resp.tool_calls[0].name == "compute_unit_economics"
    assert resp.cached_tokens == 450
    assert resp.reasoning_tokens == 90
    assert captured[0]["reasoning_effort"] == "high"
    assert "01012345678" not in captured[0]["messages"][0]["content"]

    chunks = [
        ch
        async for ch in gw.stream_chat_with_tools(
            messages=[{"role": "user", "content": "Check readiness"}],
            tools=[{"type": "function", "function": {"name": "check_readiness"}}],
            reasoning_effort="medium",
        )
    ]
    final_chunk = chunks[-1]
    assert final_chunk.done is True and final_chunk.response is not None
    assert final_chunk.response.tool_calls[0].name == "check_readiness"
    assert tracker.total_cached_tokens == 830
    assert tracker.total_reasoning_tokens == 210


# ---------------------------------------------------------------------------
# 2. Full 6-Turn Conversational Egyptian Arabic Trajectory (End-to-End)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_six_turn_autonomous_conversation_memory_streaming_and_adaptive_reasoning() -> None:
    scripted_llm = _ScriptedAgentLLM(
        [
            # --- TURN 1: Greeting (0 tools, 1 step) ---
            LLMToolResponse(
                content=(
                    "أهلًا بيك! أنا ريتا، مستشارة قرارات البيزنس بتاعتك. "
                    "قولي مشروعك شغال في إيه وإيه القرار اللي عايز تاخده النهاردة؟"
                ),
                prompt_tokens=300,
                completion_tokens=35,
            ),
            # --- TURN 2: Partial info -> save_business_facts + check_readiness -> ask_user ---
            LLMToolResponse(
                tool_calls=[
                    ToolCallSpec(
                        id="t2_c1",
                        name="save_business_facts",
                        arguments={
                            "reason": "المستخدمة ذكرت ميزانية الإعلانات الشهرية 20000 جنيه صراحة.",
                            "facts": [
                                {
                                    "key": "monthly_ad_budget",
                                    "value": 20000,
                                    "evidence_quote": "بصرف 20 ألف إعلانات",
                                }
                            ],
                        },
                    ),
                    ToolCallSpec(
                        id="t2_c2",
                        name="check_readiness",
                        arguments={
                            "reason": "التأكد من توفر باقي الأرقام المطلوبة قبل توزيع الميزانية.",
                            "goal": "budget_allocation",
                        },
                    ),
                ],
                prompt_tokens=420,
                completion_tokens=60,
            ),
            LLMToolResponse(
                tool_calls=[
                    ToolCallSpec(
                        id="t2_c3",
                        name="ask_user",
                        arguments={
                            "reason": (
                                "ناقص متوسط سعر الطلب وتكلفة البضاعة لحساب الهامش بدون تخمين."
                            ),
                            "message": (
                                "تمام، ميزانية [[profile.monthly_ad_budget]] نقطة بداية ممتازة. "
                                "علشان أوزعها لك رياضيًا على القنوات الصح، محتاجة أعرف: "
                                "متوسط سعر الأوردر عندك كام، وتكلفة البضاعة فيه كام؟"
                            ),
                            "awaiting_facts": ["avg_order_value", "cogs_per_order"],
                            "pending_goal": "budget_allocation",
                        },
                    )
                ],
                prompt_tokens=510,
                completion_tokens=70,
            ),
            # --- TURN 3: Remaining facts -> parallel compute+OR+playbooks -> stream slots ---
            LLMToolResponse(
                tool_calls=[
                    ToolCallSpec(
                        id="t3_c1",
                        name="save_business_facts",
                        arguments={
                            "reason": (
                                "المستخدمة أضافت متوسط الطلب والتكلفة والمرتجعات وعدد الطلبات."
                            ),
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
                                    "key": "cod_return_rate",
                                    "value": 22,
                                    "evidence_quote": "المرتجعات 22%",
                                },
                                {
                                    "key": "monthly_orders",
                                    "value": 260,
                                    "evidence_quote": "الطلبات 260",
                                },
                            ],
                        },
                    ),
                    ToolCallSpec(
                        id="t3_c2",
                        name="compute_unit_economics",
                        arguments={"reason": "حساب صافي هامش الطلب ونقطة التعادل بدقة."},
                    ),
                    ToolCallSpec(
                        id="t3_c3",
                        name="run_optimization",
                        arguments={
                            "reason": "إيجاد التوزيع الأمثل للميزانية باستخدام محرك بحوث العمليات.",
                            "model": "budget_allocation",
                        },
                    ),
                    ToolCallSpec(
                        id="t3_c4",
                        name="find_playbooks",
                        arguments={"reason": "اختيار خطة تنفيذ مناسبة لارتفاع نسبة المرتجعات."},
                    ),
                ],
                prompt_tokens=620,
                completion_tokens=130,
                cached_tokens=400,
            ),
            LLMToolResponse(
                content=(
                    "بناءً على محرّك بحوث العمليات، صافي هامش الطلب "
                    "[[engine.net_margin_per_order]] وصافي الربح الشهري الأمثل يرتفع من "
                    "[[or.baseline_profit]] إلى [[or.optimal_profit]] "
                    "بنسبة تحسّن [[or.uplift_pct]].\n"
                    "- إعادة الاستهداف: [[or.alloc.meta_retargeting.optimal]].\n"
                    "الخطوات القادمة:\n"
                    "1. فعّلي تأكيد طلبات الدفع عند الاستلام عبر واتساب.\n"
                    "2. أعيدي توزيع الميزانية وفق التوزيع الأمثل أعلاه.\n"
                    "3. راجعي النتائج الأسبوع القادم."
                ),
                prompt_tokens=900,
                completion_tokens=110,
                cached_tokens=550,
            ),
            # --- TURN 4: Follow-up -> inspect_last_result ONLY (no solver recomputation) ---
            LLMToolResponse(
                tool_calls=[
                    ToolCallSpec(
                        id="t4_c1",
                        name="inspect_last_result",
                        arguments={
                            "reason": (
                                "السؤال عن قناة إعادة الاستهداف من آخر نتيجة، "
                                "لا داعي لإعادة الحل."
                            ),
                            "target": "channel",
                            "channel_id": "meta_retargeting",
                        },
                    )
                ],
                prompt_tokens=550,
                completion_tokens=45,
            ),
            LLMToolResponse(
                content=(
                    "خصصنا لإعادة الاستهداف [[or.alloc.meta_retargeting.optimal]] مقارنة بـ "
                    "[[or.alloc.meta_retargeting.current]] بسبب تناقص العائد الحدي."
                ),
                prompt_tokens=650,
                completion_tokens=45,
            ),
            # --- TURN 5: What-if -> compare_scenarios (does NOT mutate profile!) ---
            LLMToolResponse(
                tool_calls=[
                    ToolCallSpec(
                        id="t5_c1",
                        name="compare_scenarios",
                        arguments={
                            "reason": (
                                "سؤال افتراضي (لو زودت لـ 30 ألف) يجب محاكاته "
                                "دون تعديل الملف الحي."
                            ),
                            "scenario_overrides": {"monthly_ad_budget": 30000},
                            "scenario_label": "budget_30k",
                        },
                    )
                ],
                prompt_tokens=580,
                completion_tokens=55,
            ),
            LLMToolResponse(
                content=(
                    "في سيناريو زيادة الميزانية يرتفع الربح الأمثل من "
                    "[[base_or.optimal_profit]] إلى [[sim_or.optimal_profit]] "
                    "بفارق [[compare.optimal_profit_delta]] بدون تغيير ملفك الحالي."
                ),
                prompt_tokens=720,
                completion_tokens=55,
            ),
            # --- TURN 6: Infeasible target -> auto-escalates reasoning_effort to `high` ---
            LLMToolResponse(
                tool_calls=[
                    ToolCallSpec(
                        id="t6_c1",
                        name="save_business_facts",
                        arguments={
                            "reason": "المستخدمة حددت هدف ربح شهري 900000 وسيولة 25000.",
                            "facts": [
                                {
                                    "key": "target_monthly_net_profit",
                                    "value": 900000,
                                    "evidence_quote": "ربح 900000",
                                },
                                {
                                    "key": "available_working_capital",
                                    "value": 25000,
                                    "evidence_quote": "السيولة 25000",
                                },
                            ],
                        },
                    ),
                    ToolCallSpec(
                        id="t6_c2",
                        name="run_optimization",
                        arguments={
                            "reason": "اختبار إمكانية تحقيق هدف الربح تحت قيد السيولة.",
                            "model": "budget_allocation",
                        },
                    ),
                ],
                prompt_tokens=610,
                completion_tokens=80,
            ),
            LLMToolResponse(
                content=(
                    "الهدف المطلوب غير ممكن رياضيًا تحت القيود الحالية؛ "
                    "الحل الأمثل بعد التخفيف المرن يحقق "
                    "[[or.optimal_profit]] بدلًا من [[or.baseline_profit]]."
                ),
                prompt_tokens=880,
                completion_tokens=60,
            ),
        ]
    )

    agent = build_production_agent(agent_llm=scripted_llm)
    profile = BusinessProfileSnapshot(
        business_id="biz_conv6",
        niche="ecommerce",
        locale=Locale.AR,
        currency=Currency.EGP,
    )
    sess = "sess_conv6"

    # TURN 1: Greeting -> 0 tools, 1 step
    s1 = await agent.run_turn(session_id=sess, user_message="ازيك يا ريتا", profile=profile)
    assert s1["steps_taken"] == 1
    assert s1["tool_trace"] == []
    assert s1["reasoning_effort_peak"] == "medium"
    assert "ريتا" in s1["final_response"]

    # TURN 2: Partial info -> saves budget, checks readiness, asks naturally
    s2 = await agent.run_turn(
        session_id=sess,
        user_message="عندي براند هدوم وبصرف 20 ألف إعلانات وعايزة أوزعهم",
        profile=s1["profile"],
    )
    assert s2["profile"].get_numeric("monthly_ad_budget") == 20000.0
    assert s2["agent_memory"].pending_goal == "budget_allocation"
    assert set(s2["agent_memory"].awaiting_fact_keys) == {"avg_order_value", "cogs_per_order"}
    assert "20,000.00 EGP" in s2["final_response"]
    assert "[[" not in s2["final_response"]

    # TURN 3: Live SSE events -> agent.step, or.result, text.delta, trust.verified, done
    events = [
        ev
        async for ev in agent.stream_turn(
            session_id=sess,
            user_message="الأوردر 950 والبضاعة 360 والمرتجعات 22% والطلبات 260",
            profile=s2["profile"],
        )
    ]
    event_names = [ev.event for ev in events]
    for expected_ev in (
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
        assert expected_ev in event_names, f"Missing SSE event: {expected_ev}"

    step_events = [e for e in events if isinstance(e, AgentStepEvent)]
    assert any(e.data.tool == "run_optimization" and e.data.reason for e in step_events)
    assert any(isinstance(e, ProfilePatchEvent) for e in events)
    assert any(isinstance(e, EngineResultEvent) for e in events)
    assert any(isinstance(e, ORResultEvent) for e in events)
    plan_ev = next(e for e in events if isinstance(e, PlanReadyEvent))
    assert "cod-whatsapp-confirmation" in [p.playbook_id for p in plan_ev.data.playbooks]

    streamed_text = "".join(e.data.delta for e in events if isinstance(e, TextDeltaEvent))
    assert "[[" not in streamed_text
    assert "EGP" in streamed_text
    assert "%" in streamed_text

    trust_ev = next(e for e in events if isinstance(e, TrustVerifiedEvent))
    assert trust_ev.data.passed is True
    assert trust_ev.data.unverified_numbers == 0
    assert any(isinstance(e, ReportReadyEvent) for e in events)
    done_ev = next(e for e in events if isinstance(e, StreamDoneEvent))
    assert done_ev.data.report_ready is True

    # TURN 4: Follow-up -> uses inspect_last_result ONLY, zero OR recomputation
    s4 = await agent.run_turn(
        session_id=sess,
        user_message="طب ليه قللتي الريتارجتنج؟",
        profile=s2["profile"],  # checkpointer + repo hydrate fresh facts automatically!
    )
    assert [t["tool_name"] for t in s4["tool_trace"]] == ["inspect_last_result"]
    assert "EGP" in s4["final_response"]
    assert s4["trust_report"] is not None and s4["trust_report"].passed is True

    # TURN 5: What-if -> Living Business Profile monthly_ad_budget remains 20,000!
    s5 = await agent.run_turn(
        session_id=sess,
        user_message="طب لو زودت الميزانية لـ 30 ألف؟",
        profile=s4["profile"],
    )
    assert [t["tool_name"] for t in s5["tool_trace"]] == ["compare_scenarios"]
    assert s5["profile"].get_numeric("monthly_ad_budget") == 20000.0
    assert "[[" not in s5["final_response"]
    assert s5["trust_report"] is not None and s5["trust_report"].passed is True

    # TURN 6: Infeasible target -> auto-escalates `reasoning_effort` to `high`!
    s6 = await agent.run_turn(
        session_id=sess,
        user_message="عايزة أحقق ربح 900000 والسيولة 25000 بس",
        profile=s5["profile"],
    )
    assert s6["or_result"] is not None
    assert s6["or_result"].status == OptimizationStatus.INFEASIBLE_RELAXED
    assert s6["reasoning_effort_peak"] == "high"
    # Verify the synthesis call after INFEASIBLE_RELAXED actually received reasoning_effort="high"
    assert scripted_llm.calls[-1]["reasoning_effort"] == "high"
    assert s6["trust_report"] is not None and s6["trust_report"].passed is True


# ---------------------------------------------------------------------------
# 3. Trust Gate Hallucination Recovery & High-Reasoning Retry
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_trust_gate_catches_hallucinated_raw_number_and_escalates_retry() -> None:
    scripted_llm = _ScriptedAgentLLM(
        [
            # Step 1: Run optimization
            LLMToolResponse(
                tool_calls=[
                    ToolCallSpec(
                        id="h1",
                        name="run_optimization",
                        arguments={
                            "reason": "Compute optimal budget split.",
                            "model": "budget_allocation",
                        },
                    )
                ]
            ),
            # Step 2: LLM ignores slots and hallucinates $999,999!
            LLMToolResponse(content="You will easily make $999,999 next month!"),
            # Step 3: After Trust Gate rejection & escalation to `high`, LLM uses verified slots
            LLMToolResponse(
                content=(
                    "Your verified optimal monthly net profit is [[or.optimal_profit]] "
                    "(uplift [[or.uplift_pct]])."
                )
            ),
        ]
    )

    agent = build_production_agent(
        agent_llm=scripted_llm,
        guardrail_config=GuardrailConfig(max_trust_retries=1),
    )
    profile = BusinessProfileSnapshot(
        business_id="biz_trust_agent",
        locale=Locale.EN,
        currency=Currency.USD,
    )
    from core.contracts import Fact, FactUnit, ProvenanceType

    profile = profile.upsert_facts(
        [
            Fact(
                business_id="biz_trust_agent",
                key="monthly_ad_budget",
                value=3000.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="seed",
            ),
            Fact(
                business_id="biz_trust_agent",
                key="avg_order_value",
                value=70.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="seed",
            ),
            Fact(
                business_id="biz_trust_agent",
                key="cogs_per_order",
                value=25.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="seed",
            ),
        ]
    )

    res = await agent.run_turn(
        session_id="sess_trust_agent",
        user_message="Optimize my ad budget please.",
        profile=profile,
    )
    assert "999,999" not in res["final_response"]
    assert "USD" in res["final_response"]
    assert res["reasoning_effort_peak"] == "high"
    assert scripted_llm.calls[-1]["reasoning_effort"] == "high"
    assert res["trust_report"] is not None and res["trust_report"].passed is True


# ---------------------------------------------------------------------------
# 4. Excel Sales Upload via Autonomous `analyze_sales_file` Tool
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_autonomous_agent_ingests_excel_sales_file_and_drops_pii() -> None:
    excel_path = FIXTURES_DIR / "sample_clothing_store.xlsx"
    excel_bytes = excel_path.read_bytes()

    scripted_llm = _ScriptedAgentLLM(
        [
            LLMToolResponse(
                tool_calls=[
                    ToolCallSpec(
                        id="x1",
                        name="analyze_sales_file",
                        arguments={
                            "reason": (
                                "User uploaded an Excel sales file; extract verified AOV, "
                                "orders, and return rate."
                            )
                        },
                    )
                ]
            ),
            LLMToolResponse(
                content=(
                    "تم تحليل ملف المبيعات وحذف البيانات الشخصية تلقائيًا: "
                    "متوسط قيمة الطلب [[profile.avg_order_value]] "
                    "ونسبة المرتجعات [[profile.cod_return_rate]]."
                )
            ),
        ]
    )

    agent = build_production_agent(agent_llm=scripted_llm)
    profile = BusinessProfileSnapshot(
        business_id="biz_excel_agent",
        niche="ecommerce",
        locale=Locale.AR,
        currency=Currency.EGP,
    )
    res = await agent.run_turn(
        session_id="sess_excel_agent",
        user_message="اتفضلي شيت المبيعات بتاع الشهر ده حلليه.",
        profile=profile,
        uploaded_file_bytes=excel_bytes,
        uploaded_filename="sample_clothing_store.xlsx",
    )

    assert res["profile"].get_numeric("avg_order_value") is not None
    assert res["profile"].get_numeric("monthly_orders") is not None
    assert "[[" not in res["final_response"]
    assert "EGP" in res["final_response"]
    assert res["trust_report"] is not None and res["trust_report"].passed is True
