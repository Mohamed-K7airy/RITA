"""Unit & integration tests for `core/gateway` (Owner: محمد خيري)."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from typing import Any

import pytest
from pydantic import BaseModel, Field

from core.contracts import (
    BusinessProfileSnapshot,
    Currency,
    LLMGatewayProtocol,
    Locale,
)
from core.gateway import (
    CostTracker,
    GatewayConfig,
    GatewayExecutionError,
    LiteLLMGateway,
    LLMCallMetric,
    estimate_cost_usd,
    scrub_pii,
    scrub_pii_with_audit,
)
from core.orchestrator import OrchestratorDependencies, RitaOrchestrator


class _SampleExtraction(BaseModel):
    monthly_budget: float = Field(gt=0)
    note: str


# ---------------------------------------------------------------------------
# PII Filter Tests
# ---------------------------------------------------------------------------


def test_pii_filter_redacts_egyptian_gulf_intl_phones_and_arabic_digits() -> None:
    text = (
        "كلمني على 01012345678 أو +20 111 222 3333 أو ٠١٢٣٤٥٦٧٨٩٠ "
        "أو +966 50 123 4567 — الميزانية 50000 جنيه والربح ٤٢٠٠ جنيه."
    )
    res = scrub_pii_with_audit(text)
    assert res.had_pii is True
    assert res.counts["phone"] == 4
    assert "01012345678" not in res.cleaned_text
    assert "111 222 3333" not in res.cleaned_text
    assert "٠١٢٣٤٥٦٧٨٩٠" not in res.cleaned_text
    assert "966 50 123 4567" not in res.cleaned_text
    # Business metrics in ASCII and Arabic-Indic digits MUST remain intact
    assert "50000" in res.cleaned_text
    assert "٤٢٠٠" in res.cleaned_text


def test_pii_filter_redacts_emails_national_ids_cards_and_contextual_names() -> None:
    text = (
        "اسمي أحمد سامي والعميل محمود حسن، إيميلي owner@shop.eg، "
        "الرقم القومي 29901151234567 وبطاقة 4532-0151-1283-0366. "
        "Contact: John Doe. متوسط الطلب 850 والمرتجعات 22% والطلبات 1,250 شهريًا."
    )
    res = scrub_pii_with_audit(text)
    assert "[REDACTED_EMAIL]" in res.cleaned_text
    assert "[REDACTED_ID]" in res.cleaned_text
    assert "[REDACTED_CARD]" in res.cleaned_text
    assert res.cleaned_text.count("[REDACTED_NAME]") == 3
    for raw_pii in ("أحمد سامي", "محمود حسن", "John Doe", "owner@shop.eg", "29901151234567"):
        assert raw_pii not in res.cleaned_text
    # Audit counts contain ONLY category totals, never raw PII
    assert set(res.counts.keys()) == {"email", "card", "national_id", "name"}
    # Business numbers preserved
    assert "850" in res.cleaned_text
    assert "22%" in res.cleaned_text
    assert "1,250" in res.cleaned_text


def test_pii_filter_does_not_corrupt_clean_business_conversation() -> None:
    ar_msg = (
        "أنا عندي متجر إلكتروني، الميزانية 30000 جنيه، متوسط الطلب 450، "
        "المرتجعات 20% وطاقة الشحن 400 طلب."
    )
    en_msg = (
        "Monthly budget is $3,000, AOV $65, COGS $22, "
        "return rate 18%, capacity 400 orders/week."
    )
    assert scrub_pii(ar_msg) == ar_msg
    assert scrub_pii(en_msg) == en_msg
    assert scrub_pii_with_audit(ar_msg).had_pii is False


# ---------------------------------------------------------------------------
# CostTracker Tests
# ---------------------------------------------------------------------------


def test_cost_tracker_metrics_and_callback_hook() -> None:
    recorded: list[LLMCallMetric] = []
    tracker = CostTracker(on_record=recorded.append)
    cost = estimate_cost_usd(
        model="gemini/gemini-2.5-flash",
        prompt_tokens=1000,
        completion_tokens=500,
    )
    assert cost > 0

    tracker.record(
        LLMCallMetric(
            model="gemini/gemini-2.5-flash",
            prompt_tokens=1000,
            completion_tokens=500,
            estimated_cost_usd=cost,
            latency_ms=320.5,
            fallback_used=False,
        )
    )
    tracker.record(
        LLMCallMetric(
            model="openai/gpt-4o-mini",
            prompt_tokens=500,
            completion_tokens=200,
            estimated_cost_usd=0.0002,
            latency_ms=410.0,
            fallback_used=True,
        )
    )

    assert len(recorded) == 2
    assert tracker.total_tokens == 2200
    assert tracker.fallback_count == 1
    assert tracker.total_latency_ms == pytest.approx(730.5)


# ---------------------------------------------------------------------------
# LiteLLMGateway Tests
# ---------------------------------------------------------------------------


def test_gateway_conforms_to_protocol_and_env_config(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("RITA_PRIMARY_LLM", "gemini/gemini-2.5-flash")
    monkeypatch.setenv("RITA_FALLBACK_LLMS", "openai/gpt-4o-mini,anthropic/claude-3-5-haiku-latest")
    monkeypatch.setenv("RITA_LLM_TIMEOUT", "15")
    cfg = GatewayConfig.from_env()
    assert cfg.model_chain == [
        "gemini/gemini-2.5-flash",
        "openai/gpt-4o-mini",
        "anthropic/claude-3-5-haiku-latest",
    ]
    assert cfg.timeout_seconds == 15.0
    assert isinstance(LiteLLMGateway(config=cfg), LLMGatewayProtocol)


@pytest.mark.asyncio
async def test_complete_structured_scrubs_pii_and_parses_fenced_json() -> None:
    captured_calls: list[dict[str, Any]] = []

    async def fake_acompletion(**kwargs: Any) -> dict[str, Any]:
        captured_calls.append(kwargs)
        return {
            "choices": [
                {
                    "message": {
                        "content": '```json\n{"monthly_budget": 50000, "note": "ok"}\n```'
                    }
                }
            ],
            "usage": {"prompt_tokens": 120, "completion_tokens": 30},
        }

    tracker = CostTracker()
    gw = LiteLLMGateway(cost_tracker=tracker, acompletion_fn=fake_acompletion)
    result = await gw.complete_structured(
        system_prompt="Extract metrics",
        user_prompt="رقمي 01099887766 وإيميلي boss@store.eg والميزانية 50000",
        response_model=_SampleExtraction,
        locale=Locale.AR,
    )

    assert result.monthly_budget == 50000.0
    assert len(captured_calls) == 1
    sent_user_msg = captured_calls[0]["messages"][1]["content"]
    assert "01099887766" not in sent_user_msg
    assert "boss@store.eg" not in sent_user_msg
    assert "50000" in sent_user_msg
    assert tracker.total_tokens == 150
    assert tracker.fallback_count == 0


@pytest.mark.asyncio
async def test_complete_structured_falls_back_on_primary_failure() -> None:
    calls: list[str] = []

    async def fake_acompletion(**kwargs: Any) -> dict[str, Any]:
        model = kwargs["model"]
        calls.append(model)
        if model == "gemini/gemini-2.5-flash":
            raise TimeoutError("Primary provider timed out")
        return {
            "choices": [{"message": {"content": '{"monthly_budget": 3000, "note": "fallback"}'}}],
            "usage": {"prompt_tokens": 100, "completion_tokens": 25},
        }

    tracker = CostTracker()
    gw = LiteLLMGateway(cost_tracker=tracker, acompletion_fn=fake_acompletion)
    result = await gw.complete_structured(
        system_prompt="Extract metrics",
        user_prompt="Budget is 3000",
        response_model=_SampleExtraction,
    )

    assert calls == ["gemini/gemini-2.5-flash", "openai/gpt-4o-mini"]
    assert result.note == "fallback"
    assert tracker.fallback_count == 1
    assert tracker.records[0].model == "openai/gpt-4o-mini"


@pytest.mark.asyncio
async def test_complete_structured_raises_when_all_providers_fail() -> None:
    async def always_fail(**kwargs: Any) -> Any:
        raise RuntimeError(f"down: {kwargs['model']}")

    gw = LiteLLMGateway(acompletion_fn=always_fail)
    with pytest.raises(GatewayExecutionError) as exc_info:
        await gw.complete_structured(
            system_prompt="sys",
            user_prompt="usr",
            response_model=_SampleExtraction,
        )
    assert "gemini/gemini-2.5-flash" in exc_info.value.errors
    assert "openai/gpt-4o-mini" in exc_info.value.errors


@pytest.mark.asyncio
async def test_stream_text_fallback_and_usage_tracking() -> None:
    async def _chunk_gen() -> AsyncIterator[dict[str, Any]]:
        yield {"choices": [{"delta": {"content": "Optimal "}}]}
        yield {"choices": [{"delta": {"content": "profit is 4200."}}]}
        yield {"choices": [], "usage": {"prompt_tokens": 80, "completion_tokens": 20}}

    async def fake_acompletion(**kwargs: Any) -> Any:
        if kwargs["model"] == "gemini/gemini-2.5-flash":
            raise ConnectionError("429 rate limit")
        return _chunk_gen()

    tracker = CostTracker()
    gw = LiteLLMGateway(cost_tracker=tracker, acompletion_fn=fake_acompletion)
    deltas = [
        d
        async for d in gw.stream_text(
            system_prompt="Summarize",
            user_prompt="Email ceo@company.com budget 3000",
            locale=Locale.EN,
        )
    ]

    assert "".join(deltas) == "Optimal profit is 4200."
    assert tracker.total_tokens == 100
    assert tracker.fallback_count == 1


@pytest.mark.asyncio
async def test_stream_text_handles_cancellation_cleanly() -> None:
    first_chunk_seen = asyncio.Event()

    async def _slow_gen() -> AsyncIterator[dict[str, Any]]:
        yield {"choices": [{"delta": {"content": "Part 1 "}}]}
        await asyncio.sleep(5)
        yield {"choices": [{"delta": {"content": "Part 2"}}]}

    async def fake_acompletion(**kwargs: Any) -> Any:
        _ = kwargs
        return _slow_gen()

    tracker = CostTracker()
    gw = LiteLLMGateway(cost_tracker=tracker, acompletion_fn=fake_acompletion)
    collected: list[str] = []

    async def _consume() -> None:
        async for delta in gw.stream_text(system_prompt="s", user_prompt="u"):
            collected.append(delta)
            first_chunk_seen.set()

    task = asyncio.create_task(_consume())
    await first_chunk_seen.wait()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task

    assert collected == ["Part 1 "]
    assert len(tracker.records) == 1


@pytest.mark.asyncio
async def test_gateway_plugs_cleanly_into_orchestrator() -> None:
    async def _grounded_stream() -> AsyncIterator[dict[str, Any]]:
        yield {"choices": [{"delta": {"content": "Your budget is 3000 and AOV is 65."}}]}
        yield {"choices": [], "usage": {"prompt_tokens": 200, "completion_tokens": 15}}

    async def fake_acompletion(**kwargs: Any) -> Any:
        _ = kwargs
        return _grounded_stream()

    tracker = CostTracker()
    gw = LiteLLMGateway(cost_tracker=tracker, acompletion_fn=fake_acompletion)
    orch = RitaOrchestrator(
        OrchestratorDependencies(gateway=gw, use_llm_for_synthesis=True)
    )
    profile = BusinessProfileSnapshot(
        business_id="biz_gw_int",
        locale=Locale.EN,
        currency=Currency.USD,
    )
    state = await orch.run_turn(
        session_id="sess_gw_1",
        user_message=(
            "Contact me at 01012345678. Budget 3000, AOV 65, COGS 22, "
            "shipping 6, return rate 18%, monthly orders 400."
        ),
        profile=profile,
        locale=Locale.EN,
    )

    assert "01012345678" not in state["sanitized_message"]
    assert state["trust_report"] is not None
    assert state["trust_report"].passed is True
    assert tracker.total_tokens == 215
