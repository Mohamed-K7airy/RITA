"""Unit & hybrid-LLM tests for `core/diagnostic` (Owner: محمد خيري)."""

from __future__ import annotations

from typing import Any

import pytest

from core.contracts import (
    Bottleneck,
    BusinessProfileSnapshot,
    BusinessStage,
    CanonicalFactKey,
    Currency,
    DiagnosticExtractorProtocol,
    Fact,
    FactUnit,
    Locale,
    ProvenanceType,
)
from core.diagnostic import (
    DIAGNOSTIC_PRIORITY_ORDER,
    DIAGNOSTIC_QUESTIONS,
    BilingualDiagnosticExtractor,
    DiagnosticExtractionPayload,
    ExtractedFactCandidate,
    get_next_diagnostic_questions,
    prioritize_missing_facts,
)
from core.gateway import LiteLLMGateway


def _make_profile(**overrides: Any) -> BusinessProfileSnapshot:
    defaults: dict[str, Any] = {
        "business_id": "biz_diag",
        "locale": Locale.AR,
        "currency": Currency.EGP,
    }
    defaults.update(overrides)
    return BusinessProfileSnapshot(**defaults)


def _fact(key: CanonicalFactKey, value: float, unit: FactUnit) -> Fact:
    return Fact(
        business_id="biz_diag",
        key=key.value,
        value=value,
        unit=unit,
        currency=Currency.EGP if unit == FactUnit.CURRENCY else None,
        provenance_type=ProvenanceType.USER_DATA,
        source_ref="unit test",
    )


# ---------------------------------------------------------------------------
# Question Bank Tests
# ---------------------------------------------------------------------------


def test_question_bank_covers_all_18_canonical_fact_keys_bilingually() -> None:
    all_keys = set(CanonicalFactKey)
    assert set(DIAGNOSTIC_QUESTIONS.keys()) == all_keys
    assert set(DIAGNOSTIC_PRIORITY_ORDER) == all_keys
    for ck in all_keys:
        q = DIAGNOSTIC_QUESTIONS[ck]
        assert q.en.strip()
        assert q.ar.strip()


def test_question_bank_prioritization_and_deduplication() -> None:
    raw = [
        CanonicalFactKey.SALES_TEAM_WEEKLY_HOURS.value,
        CanonicalFactKey.AVG_ORDER_VALUE.value,
        CanonicalFactKey.SALES_TEAM_WEEKLY_HOURS.value,
        CanonicalFactKey.COGS_PER_ORDER.value,
    ]
    prioritized = prioritize_missing_facts(raw)
    assert prioritized == [
        CanonicalFactKey.AVG_ORDER_VALUE.value,
        CanonicalFactKey.COGS_PER_ORDER.value,
        CanonicalFactKey.SALES_TEAM_WEEKLY_HOURS.value,
    ]

    qs_default = get_next_diagnostic_questions(raw, Locale.EN, limit=2)
    assert [k for k, _ in qs_default] == [
        CanonicalFactKey.SALES_TEAM_WEEKLY_HOURS.value,
        CanonicalFactKey.AVG_ORDER_VALUE.value,
    ]

    qs_prio = get_next_diagnostic_questions(raw, Locale.AR, limit=2, prioritize=True)
    assert [k for k, _ in qs_prio] == [
        CanonicalFactKey.AVG_ORDER_VALUE.value,
        CanonicalFactKey.COGS_PER_ORDER.value,
    ]


# ---------------------------------------------------------------------------
# Egyptian Arabic & English Extraction Tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_extracts_egyptian_arabic_colloquialisms_multipliers_and_fractions() -> None:
    extractor = BilingualDiagnosticExtractor()
    assert isinstance(extractor, DiagnosticExtractorProtocol)

    msg = (
        "الأوردر بـ 450 جنيه، البضاعة بتكلفني 180، الشحن 55، "
        "المرتجع ربع الطلبات، السيولة 50 ألف، المصاريف الثابتة 15 ألف، "
        "وباصرف 20 ألف إعلانات، وعدد الطلبات 320 شهريًا."
    )
    facts = await extractor.extract_facts(
        user_message=msg,
        profile=_make_profile(),
        locale=Locale.AR,
    )
    fmap = {f.key: f.value for f in facts}
    assert fmap["avg_order_value"] == 450.0
    assert fmap["cogs_per_order"] == 180.0
    assert fmap["shipping_cost_per_order"] == 55.0
    assert fmap["cod_return_rate"] == 0.25
    assert fmap["available_working_capital"] == 50_000.0
    assert fmap["fixed_monthly_costs"] == 15_000.0
    assert fmap["monthly_ad_budget"] == 20_000.0
    assert fmap["monthly_orders"] == 320.0


@pytest.mark.asyncio
async def test_extracts_advanced_metrics_in_english_and_arabic_digits() -> None:
    extractor = BilingualDiagnosticExtractor()
    en_msg = (
        "Ad budget 5k, COD fee 2.5, return shipping loss 7, gross margin 42%, "
        "repeat purchase rate 30%, blended CAC 18, blended ROAS 3.4, sales team hours 35."
    )
    en_facts = await extractor.extract_facts(
        user_message=en_msg,
        profile=_make_profile(locale=Locale.EN, currency=Currency.USD),
        locale=Locale.EN,
    )
    fmap = {f.key: f.value for f in en_facts}
    assert fmap["monthly_ad_budget"] == 5_000.0
    assert fmap["cod_fee_per_order"] == 2.5
    assert fmap["return_shipping_loss"] == 7.0
    assert fmap["gross_margin_ratio"] == 0.42
    assert fmap["repeat_purchase_rate"] == 0.30
    assert fmap["blended_cac"] == 18.0
    assert fmap["blended_roas"] == 3.4
    assert fmap["sales_team_weekly_hours"] == 35.0

    ar_digits_msg = "ميزانية الإعلانات ٦٠ ألف ومتوسط الطلب ٩٥٠ ونسبة المرتجعات ٢٢%."
    ar_facts = await extractor.extract_facts(
        user_message=ar_digits_msg,
        profile=_make_profile(),
        locale=Locale.AR,
    )
    ar_map = {f.key: f.value for f in ar_facts}
    assert ar_map["monthly_ad_budget"] == 60_000.0
    assert ar_map["avg_order_value"] == 950.0
    assert ar_map["cod_return_rate"] == 0.22


# ---------------------------------------------------------------------------
# Hybrid LLM Extraction & Anti-Hallucination Tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_llm_structured_extraction_rejects_fabricated_numbers_and_normalizes_ratios() -> None:
    payload = DiagnosticExtractionPayload(
        facts=[
            ExtractedFactCandidate(
                key=CanonicalFactKey.AVG_ORDER_VALUE,
                value=450.0,
                evidence_quote="الأوردر بـ 450",
                confidence=0.95,
            ),
            ExtractedFactCandidate(
                key=CanonicalFactKey.COD_RETURN_RATE,
                value=22.0,  # should normalize to 0.22
                evidence_quote="مرتجعات 22%",
                confidence=0.92,
            ),
            ExtractedFactCandidate(
                key=CanonicalFactKey.COGS_PER_ORDER,
                value=999.0,  # HALLUCINATED — not in message!
                evidence_quote="تكلفة البضاعة 999",
                confidence=0.9,
            ),
        ]
    )

    async def fake_acompletion(**kwargs: Any) -> dict[str, Any]:
        _ = kwargs
        return {
            "choices": [{"message": {"content": payload.model_dump_json()}}],
            "usage": {"prompt_tokens": 100, "completion_tokens": 50},
        }

    gw = LiteLLMGateway(acompletion_fn=fake_acompletion)
    extractor = BilingualDiagnosticExtractor(gateway=gw)

    facts = await extractor.extract_facts(
        user_message="عندي الأوردر بـ 450 ومرتجعات 22%.",
        profile=_make_profile(),
        locale=Locale.AR,
    )
    fmap = {f.key: f.value for f in facts}
    assert fmap["avg_order_value"] == 450.0
    assert fmap["cod_return_rate"] == 0.22
    assert "cogs_per_order" not in fmap  # Hallucinated metric blocked!


@pytest.mark.asyncio
async def test_llm_extraction_falls_back_gracefully_to_regex_on_gateway_error() -> None:
    async def failing_acompletion(**kwargs: Any) -> Any:
        _ = kwargs
        raise TimeoutError("LLM unreachable")

    gw = LiteLLMGateway(acompletion_fn=failing_acompletion)
    extractor = BilingualDiagnosticExtractor(gateway=gw)

    facts = await extractor.extract_facts(
        user_message="Budget 4000, AOV 80, return rate 20%.",
        profile=_make_profile(locale=Locale.EN, currency=Currency.USD),
        locale=Locale.EN,
    )
    fmap = {f.key: f.value for f in facts}
    assert fmap["monthly_ad_budget"] == 4000.0
    assert fmap["avg_order_value"] == 80.0
    assert fmap["cod_return_rate"] == 0.20


# ---------------------------------------------------------------------------
# Stage & Bottleneck Classification Tests
# ---------------------------------------------------------------------------


def test_classify_business_stages_and_bottlenecks() -> None:
    extractor = BilingualDiagnosticExtractor()

    # Empty profile -> UNKNOWN bottleneck
    _, b_empty = extractor.classify_business(_make_profile())
    assert b_empty == Bottleneck.UNKNOWN

    # IDEA stage (0 orders)
    s_idea, _ = extractor.classify_business(
        _make_profile().upsert_facts([_fact(CanonicalFactKey.MONTHLY_ORDERS, 0, FactUnit.COUNT)])
    )
    assert s_idea == BusinessStage.IDEA

    # FIRST_CUSTOMERS + HIGH_RETURN_RATE
    s_fc, b_ret = extractor.classify_business(
        _make_profile().upsert_facts(
            [
                _fact(CanonicalFactKey.MONTHLY_ORDERS, 30, FactUnit.COUNT),
                _fact(CanonicalFactKey.COD_RETURN_RATE, 0.24, FactUnit.RATIO),
            ]
        )
    )
    assert s_fc == BusinessStage.FIRST_CUSTOMERS
    assert b_ret == Bottleneck.HIGH_RETURN_RATE

    # GROWTH + CAPACITY_LIMIT (orders 280 / cap 300 >= 85%)
    s_gr, b_cap = extractor.classify_business(
        _make_profile().upsert_facts(
            [
                _fact(CanonicalFactKey.MONTHLY_ORDERS, 280, FactUnit.COUNT),
                _fact(CanonicalFactKey.MONTHLY_FULFILMENT_CAPACITY, 300, FactUnit.COUNT),
                _fact(CanonicalFactKey.COD_RETURN_RATE, 0.10, FactUnit.RATIO),
            ]
        )
    )
    assert s_gr == BusinessStage.GROWTH
    assert b_cap == Bottleneck.CAPACITY_LIMIT

    # SCALE + CASHFLOW_CRUNCH (liquid cash < ad_budget + orders*cogs)
    s_sc, b_cash = extractor.classify_business(
        _make_profile().upsert_facts(
            [
                _fact(CanonicalFactKey.MONTHLY_ORDERS, 600, FactUnit.COUNT),
                _fact(CanonicalFactKey.COGS_PER_ORDER, 200, FactUnit.CURRENCY),
                _fact(CanonicalFactKey.MONTHLY_AD_BUDGET, 50_000, FactUnit.CURRENCY),
                _fact(CanonicalFactKey.AVAILABLE_WORKING_CAPITAL, 80_000, FactUnit.CURRENCY),
                _fact(CanonicalFactKey.COD_RETURN_RATE, 0.10, FactUnit.RATIO),
            ]
        )
    )
    assert s_sc == BusinessStage.SCALE
    assert b_cash == Bottleneck.CASHFLOW_CRUNCH

    # Large working capital MUST NOT falsely trigger CASHFLOW_CRUNCH; triggers HIGH_CAC instead
    _, b_cac = extractor.classify_business(
        _make_profile().upsert_facts(
            [
                _fact(CanonicalFactKey.MONTHLY_ORDERS, 200, FactUnit.COUNT),
                _fact(CanonicalFactKey.COGS_PER_ORDER, 200, FactUnit.CURRENCY),
                _fact(CanonicalFactKey.MONTHLY_AD_BUDGET, 20_000, FactUnit.CURRENCY),
                _fact(CanonicalFactKey.AVAILABLE_WORKING_CAPITAL, 500_000, FactUnit.CURRENCY),
                _fact(CanonicalFactKey.BLENDED_ROAS, 1.4, FactUnit.COUNT),
            ]
        )
    )
    assert b_cac == Bottleneck.HIGH_CAC
