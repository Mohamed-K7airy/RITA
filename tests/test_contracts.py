"""Unit tests for `core/contracts` (Facts, Concavity, ResearchBundle, ToolResult, SSE)."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta

import pytest
from pydantic import ValidationError

from core.contracts import (
    PIPELINE_EXECUTION_ORDER,
    BusinessProfileSnapshot,
    ChannelSpec,
    Currency,
    Fact,
    FactUnit,
    Locale,
    PipelineStage,
    ProvenanceType,
    ResearchBundle,
    ResearchFinding,
    ResponseSegment,
    StageUpdateData,
    StageUpdateEvent,
    ToolResult,
    ToolStatus,
)


def test_fact_rejects_percentage_over_one_for_ratio_unit() -> None:
    with pytest.raises(ValidationError, match=r"\[0\.0, 1\.0\]"):
        Fact(
            business_id="biz_1",
            key="cod_return_rate",
            value=22.0,
            unit=FactUnit.RATIO,
            provenance_type=ProvenanceType.USER_DATA,
            source_ref="test",
        )


def test_fact_rejects_non_snake_case_key() -> None:
    with pytest.raises(ValidationError, match="snake_case"):
        Fact(
            business_id="biz_1",
            key="ReturnRate",
            value=0.22,
            unit=FactUnit.RATIO,
            provenance_type=ProvenanceType.USER_DATA,
            source_ref="test",
        )


def test_profile_upsert_increments_version_immutably() -> None:
    p0 = BusinessProfileSnapshot(business_id="biz_1", currency=Currency.EGP, locale=Locale.AR)
    f1 = Fact(
        business_id="biz_1",
        key="monthly_ad_budget",
        value=50000,
        unit=FactUnit.CURRENCY,
        provenance_type=ProvenanceType.USER_DATA,
        source_ref="turn 1",
    )
    p1 = p0.upsert_facts([f1])
    assert len(p0.facts) == 0
    assert p1.facts["monthly_ad_budget"].version == 1
    assert p1.facts["monthly_ad_budget"].currency == Currency.EGP

    f2 = f1.model_copy(update={"value": 65000, "source_ref": "turn 2"})
    p2 = p1.upsert_facts([f2])
    assert p2.facts["monthly_ad_budget"].version == 2
    assert p2.get_numeric("monthly_ad_budget") == 65000.0


def test_channel_spec_enforces_concave_diminishing_returns() -> None:
    with pytest.raises(ValidationError, match="concavity"):
        ChannelSpec(
            channel_id="meta",
            current_spend=100,
            min_spend=0,
            max_spend=500,
            net_margin_per_order=20,
            response_segments=[
                ResponseSegment(max_spend=250, marginal_orders_per_currency=0.05),
                ResponseSegment(max_spend=250, marginal_orders_per_currency=0.10),
            ],
        )


def test_typed_sse_event_wire_format_preserves_arabic_and_event_id() -> None:
    ev = StageUpdateEvent(
        data=StageUpdateData(
            step="optimize",
            status="running",
            label_en="Solving optimal budget allocation...",
            label_ar="جاري حساب التوزيع الأمثل للميزانية...",
        )
    )
    wire = ev.to_sse(event_id="evt_09")
    assert wire.startswith("id: evt_09\nevent: stage.update\ndata: ")
    assert wire.endswith("\n\n")
    data_line = wire.splitlines()[2].removeprefix("data: ")
    parsed = json.loads(data_line)
    assert parsed["label_ar"] == "جاري حساب التوزيع الأمثل للميزانية..."


def test_research_bundle_enforces_3_to_5_dated_sources_and_token_budget() -> None:
    now = datetime.now(UTC)
    f = [
        ResearchFinding(
            claim=f"Finding {i}",
            source_url=f"https://example.com/source-{i}",
            source_title=f"Source {i}",
            source_date=date(2026, 10, 1),
        )
        for i in range(2)
    ]
    # Fewer than 3 sources must fail validation
    with pytest.raises(ValidationError):
        ResearchBundle(
            niche="ecommerce",
            generated_at=now,
            expires_at=now + timedelta(days=3),
            findings=f,
            sources_used=2,
            tokens_used=1000,
            token_budget=5000,
        )

    # Exceeding token_budget must fail validation
    f3 = [
        *f,
        ResearchFinding(
            claim="Finding 2",
            source_url="https://example.com/source-2",
            source_title="Source 2",
            source_date=date(2026, 10, 2),
        ),
    ]
    with pytest.raises(ValidationError, match="token_budget"):
        ResearchBundle(
            niche="ecommerce",
            generated_at=now,
            expires_at=now + timedelta(days=3),
            findings=f3,
            sources_used=3,
            tokens_used=9000,
            token_budget=5000,
        )


def test_pipeline_order_and_tool_result_contract() -> None:
    assert [s.value for s in PIPELINE_EXECUTION_ORDER] == [
        "intake",
        "diagnostic",
        "compute",
        "optimize",
        "plan",
        "report",
    ]
    tr = ToolResult[dict[str, int]](
        tool_name="engine.compute",
        stage=PipelineStage.COMPUTE,
        status=ToolStatus.OK,
        data={"profit": 1200},
        attempts=2,
        latency_ms=4.2,
    )
    assert tr.is_ok is True
    assert tr.audit_entry()["attempts"] == 2
