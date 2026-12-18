"""Building the report document from the orchestrator payload."""

from datetime import date

import pytest
from report_samples import SUMMARY, demo_payload, demo_profile

from core.contracts.common import BilingualText
from core.contracts.financial import FinancialComputeResult, FinancialScenarios
from core.contracts.tools import ReportPayload
from core.reports import UnsourcedNumberError, build_document


def test_document_is_built_from_a_verified_payload() -> None:
    document = build_document(demo_payload(), summary=SUMMARY, country_code="EG")
    assert document.report_id.startswith("rpt_")
    assert document.country_code == "EG"
    assert document.headline_keys == [
        "engine.net_margin_per_order",
        "engine.monthly_net_profit",
        "engine.breakeven_cpa",
        "engine.breakeven_roas",
    ]
    assert document.formatted("engine.net_margin_per_order") == "170.00 EGP"
    assert document.formatted("engine.breakeven_roas") == "2.9x"


def test_every_number_carries_a_source_a_date_and_a_version() -> None:
    document = build_document(demo_payload(), summary=SUMMARY)
    assert len(document.numbers) >= 20
    for one in document.numbers:
        assert one.source
        assert isinstance(one.as_of, date)
        assert one.version >= 1


def test_engine_numbers_take_their_source_from_the_engine() -> None:
    document = build_document(demo_payload(), summary=SUMMARY)
    margin = document.by_key["engine.net_margin_per_order"]
    assert margin.source == "core.engine.unit_economics:net_margin@1.0.0"
    assert margin.version == 1


def test_fact_numbers_keep_the_fact_provenance() -> None:
    document = build_document(demo_payload(), summary=SUMMARY)
    fact_number = document.by_key["fact.avg_order_value"]
    assert fact_number.source == "user:onboarding"
    assert fact_number.as_of == date(2026, 12, 15)
    assert fact_number.formatted() == "500.00 EGP"


def test_percentages_come_from_ratio_facts() -> None:
    document = build_document(demo_payload(), summary=SUMMARY)
    assert document.formatted("fact.gross_margin_ratio") == "60.0%"
    assert document.formatted("fact.cod_return_rate") == "20.0%"


def test_every_registered_number_is_shown_somewhere() -> None:
    document = build_document(demo_payload(), summary=SUMMARY)
    shown = set(document.headline_keys)
    for table in document.tables:
        for row in table.rows:
            shown.update(row.keys)
    assert {number.key for number in document.numbers} == shown


def test_a_payload_without_a_financial_result_is_refused() -> None:
    payload = demo_payload()
    empty = ReportPayload(
        business_id=payload.business_id,
        session_id=payload.session_id,
        locale=payload.locale,
        currency=payload.currency,
        generated_at=payload.generated_at,
        profile_snapshot=demo_profile(),
        executive_summary="nothing computed yet",
        trust_report=payload.trust_report,
    )
    with pytest.raises(ValueError):
        build_document(empty, summary=SUMMARY)


def test_a_summary_with_an_unsourced_number_is_refused() -> None:
    bad = BilingualText(
        en="The business makes 9,999.00 EGP a month.",
        ar="النشاط يحقق 9,999.00 EGP شهريًا.",
    )
    with pytest.raises(UnsourcedNumberError):
        build_document(demo_payload(), summary=bad)


def test_the_contracts_executive_summary_is_not_used_for_both_languages() -> None:
    # The contract carries one string; a bilingual report needs both, so the
    # caller supplies them. The payload's own summary never leaks into a report.
    document = build_document(demo_payload(), summary=SUMMARY)
    assert "the model's own one-line summary" not in document.paragraphs[0].body.en
    assert document.paragraphs[0].body.ar == SUMMARY.ar


def test_reports_render_a_plain_contract_result() -> None:
    """core/reports does not require the engine's subclass, only the contract."""
    plain = FinancialComputeResult(
        currency=demo_payload().currency,
        net_margin_per_order=170.0,
        cod_return_loss_per_order=22.0,
        breakeven_cpa=170.0,
        breakeven_roas=2.9412,
        monthly_net_profit=4000.0,
        scenarios=FinancialScenarios(pessimistic=-37.5, base=4000.0, optimistic=8562.5),
    )
    payload = demo_payload().model_copy(update={"financial_result": plain})
    document = build_document(
        payload,
        summary=BilingualText(
            en="The business keeps 170.00 EGP per order after returns.",
            ar="النشاط يحتفظ بـ 170.00 EGP لكل طلب بعد المرتجعات.",
        ),
    )
    margin = document.by_key["engine.net_margin_per_order"]
    assert margin.source == "core.engine:net_margin_per_order@1.0.0"
    assert margin.version == 1
    # numbers the contract does not carry are simply absent, not invented
    assert "engine.monthly_revenue" not in document.by_key
    assert "engine.breakeven_orders" not in document.by_key
    assert document.formatted("engine.monthly_net_profit") == "4,000.00 EGP"
