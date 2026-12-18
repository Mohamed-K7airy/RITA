"""Unit tests for `NumberSlotRegistry` and streaming `SlotStreamRenderer`."""

from __future__ import annotations

from core.contracts import (
    BusinessProfileSnapshot,
    Currency,
    Fact,
    FactUnit,
    Locale,
    ProvenanceType,
)
from core.orchestrator.agent.slots import NumberSlotRegistry, SlotStreamRenderer
from core.orchestrator.tool_bridge import build_financial_request, compute_baseline_financials


def test_number_slot_registry_registers_profile_and_financial_slots() -> None:
    profile = BusinessProfileSnapshot(
        business_id="biz_slots",
        locale=Locale.AR,
        currency=Currency.EGP,
    ).upsert_facts(
        [
            Fact(
                business_id="biz_slots",
                key="monthly_ad_budget",
                value=20000.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="chat",
            ),
            Fact(
                business_id="biz_slots",
                key="avg_order_value",
                value=450.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="chat",
            ),
            Fact(
                business_id="biz_slots",
                key="cogs_per_order",
                value=180.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="chat",
            ),
            Fact(
                business_id="biz_slots",
                key="cod_return_rate",
                value=0.20,
                unit=FactUnit.RATIO,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="chat",
            ),
        ]
    )

    reg = NumberSlotRegistry()
    prof_summary = reg.register_profile(profile)
    assert prof_summary["monthly_ad_budget"]["slot"] == "[[profile.monthly_ad_budget]]"
    assert "20,000.00 EGP" in prof_summary["monthly_ad_budget"]["display"]
    assert prof_summary["cod_return_rate"]["display"] == "20.0%"

    fin_req = build_financial_request(profile)
    assert fin_req is not None
    fin_res = compute_baseline_financials(fin_req)
    fin_summary = reg.register_financial(fin_res)
    assert fin_summary["net_margin_per_order"]["slot"] == "[[engine.net_margin_per_order]]"

    rendered, unknown = reg.render_text(
        "الميزانية [[profile.monthly_ad_budget]] وصافي هامش الطلب [[engine.net_margin_per_order]]."
    )
    assert unknown == []
    assert "20,000.00 EGP" in rendered
    assert "[[" not in rendered

    pool = reg.to_verified_number_pool()
    assert pool["profile:monthly_ad_budget"] == 20000.0
    assert pool["engine:net_margin_per_order"] == fin_res.net_margin_per_order


def test_slot_stream_renderer_handles_split_brackets_and_unknown_slots() -> None:
    reg = NumberSlotRegistry()
    reg.register(
        slot_id="or.uplift_pct",
        value=18.4,
        display="18.40%",
        provenance=ProvenanceType.OPTIMIZED,
    )
    reg.register(
        slot_id="or.optimal_profit",
        value=42500.0,
        display="42,500.00 EGP",
        provenance=ProvenanceType.OPTIMIZED,
    )

    renderer = SlotStreamRenderer(reg)
    # Intentionally split across single '[' and mid-identifier boundaries
    chunks = [
        "التحسن المتوقع [",
        "[or.up",
        "lift_pct]] والربح [",
        "[or.optimal_profit]",
        "] مع علامة مجهولة [[does.not.exist]].",
    ]
    out = "".join(renderer.feed(c) for c in chunks) + renderer.flush()

    assert "18.40%" in out
    assert "42,500.00 EGP" in out
    assert "[[does.not.exist]]" in out
    assert renderer.resolved_slots == ["or.uplift_pct", "or.optimal_profit"]
    assert renderer.unknown_slots == ["does.not.exist"]


def test_number_slot_registry_registers_extended_engine_metrics() -> None:
    from core.engine import ENGINE_VERSION, compute

    profile = BusinessProfileSnapshot(
        business_id="biz_ext",
        locale=Locale.AR,
        currency=Currency.EGP,
    ).upsert_facts(
        [
            Fact(
                business_id="biz_ext",
                key="monthly_ad_budget",
                value=5000.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="chat",
            ),
            Fact(
                business_id="biz_ext",
                key="avg_order_value",
                value=500.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="chat",
            ),
            Fact(
                business_id="biz_ext",
                key="cogs_per_order",
                value=200.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="chat",
            ),
            Fact(
                business_id="biz_ext",
                key="monthly_orders",
                value=100.0,
                unit=FactUnit.COUNT,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="chat",
            ),
            Fact(
                business_id="biz_ext",
                key="fixed_monthly_costs",
                value=8000.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="chat",
            ),
            Fact(
                business_id="biz_ext",
                key="repeat_purchase_rate",
                value=0.3,
                unit=FactUnit.RATIO,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="chat",
            ),
            Fact(
                business_id="biz_ext",
                key="blended_cac",
                value=150.0,
                unit=FactUnit.CURRENCY,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="chat",
            ),
            Fact(
                business_id="biz_ext",
                key="monthly_fulfilment_capacity",
                value=125.0,
                unit=FactUnit.COUNT,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="chat",
            ),
        ]
    )

    fin_req = build_financial_request(profile)
    assert fin_req is not None
    assert fin_req.repeat_purchase_rate == 0.3
    assert fin_req.blended_cac == 150.0
    assert fin_req.monthly_fulfilment_capacity == 125.0

    fin_res = compute(fin_req)
    assert fin_res.engine_version == ENGINE_VERSION

    reg = NumberSlotRegistry()
    summary = reg.register_financial(fin_res)
    for key in (
        "monthly_revenue",
        "delivered_orders",
        "breakeven_orders",
        "ltv",
        "ltv_to_cac",
        "capacity_utilisation",
    ):
        assert key in summary
        assert summary[key]["slot"] == f"[[engine.{key}]]"

    pool = reg.to_verified_number_pool()
    assert pool["engine:monthly_revenue"] == fin_res.monthly_revenue
    assert pool["engine:ltv"] == fin_res.ltv
    assert "engine:sensitivity[0]" in pool
