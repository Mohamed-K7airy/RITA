"""Tests for `core/trust` — numeric verification, provenance tagging and the Critic pass.

Owner: أمير (`core/trust` + `evals`).

Every case here is a sentence a real reply could contain. The verifier's job is to
read it the way a person would, then refuse anything the deterministic layers never
produced.
"""

from __future__ import annotations

import pytest

from core.contracts.common import ProvenanceType
from core.contracts.playbooks_and_trust import TrustVerificationReport
from core.trust.verifier import DeterministicTrustVerifier, RejectCode

POOL = {
    "profile:monthly_ad_budget": 50_000.0,
    "profile:monthly_orders": 900.0,
    "profile:cod_return_rate": 0.09,
    "engine:net_margin_per_order": 95.22,
    "engine:monthly_net_profit": 10_698.0,
    "or:optimal_objective": 18_329.89,
    "or:objective_uplift_pct": 71.34,
    "or:shadow:monthly_fulfilment_capacity_orders": 5.91,
    "sourced:market:cod_return_benchmark": 0.05,
    "estimated:next_month_orders": 972.0,
    "playbook:cod:step1_minutes": 15.0,
}


def verify(text: str, pool: dict[str, float] | None = None, **kwargs) -> TrustVerificationReport:
    return DeterministicTrustVerifier().verify_text(
        response_text=text,
        verified_number_pool=POOL if pool is None else pool,
        **kwargs,
    )


# ---------------------------------------------------------------------------
# Reading what a person wrote
# ---------------------------------------------------------------------------


def test_arabic_digits_and_separators_read_as_ascii_numbers() -> None:
    report = verify("الميزانية ٥٠٬٠٠٠ جنيه على ٩٠٠ طلب، وصافي الهامش ٩٥٫٢٢ جنيه.")
    assert report.passed is True
    assert report.unverified_numbers == 0
    assert report.provenance_tags["50,000"] is ProvenanceType.USER_DATA
    assert report.provenance_tags["95.22"] is ProvenanceType.COMPUTED


def test_shorthand_scale_notation_is_read_at_its_written_precision() -> None:
    report = verify("Ad budget is 50K USD across 900 orders, with 1.5K extra sessions.")
    # 50K grounds against profile:monthly_ad_budget; 1.5K has no documented source.
    assert report.provenance_tags["50K"] is ProvenanceType.USER_DATA
    assert report.unverified_numbers == 1
    assert "1.5K" in (report.rejection_reason or "")


def test_scale_suffix_widens_the_written_precision() -> None:
    # 18.3K claims +/-50, so the documented 18,329.89 is inside it.
    report = verify("The optimal plan nets 18.3K a month.")
    assert report.passed is True
    assert report.provenance_tags["18.3K"] is ProvenanceType.OPTIMIZED


def test_arabic_scale_words_and_word_numerals() -> None:
    report = verify("ميزانية 50 ألف، والطلبات 900، والربح الأمثل 18.3 ألف.")
    assert report.passed is True
    assert report.provenance_tags["50K"] is ProvenanceType.USER_DATA
    assert report.provenance_tags["18.3K"] is ProvenanceType.OPTIMIZED


@pytest.mark.parametrize(
    ("text", "value"),
    [
        ("الربح المتوقع نص مليون جنيه.", 500_000.0),
        ("الربح المتوقع نصف مليون جنيه.", 500_000.0),
        ("الربح المتوقع ربع مليون جنيه.", 250_000.0),
        ("الطلبات مليونين في السنة.", 2_000_000.0),
        ("الطلبات ألفين في الشهر.", 2_000.0),
        ("الربح مليون ونص جنيه.", 1_500_000.0),
        ("Revenue of half a million EGP.", 500_000.0),
    ],
)
def test_word_numerals_are_read_without_any_digit(text: str, value: float) -> None:
    report = verify(text, pool={"engine:monthly_net_profit": value})
    assert report.passed is True, report.rejection_reason
    assert report.claims[0].parsed_value == pytest.approx(value)


def test_currency_symbols_and_words_keep_the_number_readable() -> None:
    pool = {"engine:net_margin_per_order": 95.22, "engine:monthly_net_profit": 10_698.0}
    for text in (
        "Each order keeps $95.22 after returns.",
        "Each order keeps 95.22 USD after returns.",
        "كل طلب بيسيب 95.22 جنيه بعد المرتجعات.",
        "كل طلب بيسيب ٩٥٫٢٢ ج.م بعد المرتجعات.",
    ):
        report = verify(text, pool=pool)
        assert report.passed is True, (text, report.rejection_reason)
        assert report.verified_numbers == 1


def test_percentage_matches_both_the_ratio_and_the_percent_form() -> None:
    report = verify("نسبة المرتجعات 9% مقابل 5% للسوق.")
    assert report.passed is True
    assert report.provenance_tags["9%"] is ProvenanceType.USER_DATA
    assert report.provenance_tags["5%"] is ProvenanceType.SOURCED


def test_hedged_number_gets_the_configured_tolerance() -> None:
    report = verify("نسبة المرتجعات حوالي 9.1% فقط.", pool={"profile:cod_return_rate": 0.09})
    assert report.passed is True


def test_structural_digits_are_not_business_figures() -> None:
    text = (
        "### 3-Step Action Plan\n"
        "1. Confirm every order within 15 minutes (see ADR-010 and https://example.org/a1).\n"
        "2. Re-read step 2 of the playbook dated 2026-12-09.\n"
        "**Shadow price:** `monthly_fulfilment_capacity_orders` — extra profit per +1 USD "
        "of capacity is 5.91 USD.\n"
    )
    report = verify(text)
    assert report.passed is True, report.rejection_reason
    assert [claim.raw_text for claim in report.claims] == ["15", "5.91"]


# ---------------------------------------------------------------------------
# Refusing what no layer produced
# ---------------------------------------------------------------------------


def test_invented_number_is_refused_with_an_explicit_reason() -> None:
    report = verify("The optimal plan nets 24,930.00 USD a month.")
    assert report.passed is False
    assert report.unverified_numbers == 1
    assert "24,930.00" in (report.rejection_reason or "")
    assert RejectCode.NO_SOURCE.value in (report.rejection_reason or "")


def test_number_just_outside_written_precision_is_refused() -> None:
    verification = DeterministicTrustVerifier().verify(
        response_text="Each delivered order keeps 95.23 USD.",
        verified_number_pool={"engine:net_margin_per_order": 95.22},
    )
    assert verification.report.passed is False
    assert verification.rejection_code("95.23") is RejectCode.OUTSIDE_TOLERANCE
    assert "95.22" in verification.claims[0].detail


def test_empty_pool_cannot_ground_anything() -> None:
    verification = DeterministicTrustVerifier().verify(
        response_text="Net profit is 10,698.00 USD.",
        verified_number_pool={},
    )
    assert verification.report.passed is False
    assert verification.rejection_code("10,698.00") is RejectCode.EMPTY_POOL


def test_provenance_tags_cover_all_five_documented_types() -> None:
    report = verify(
        "الميزانية 50,000 والطلبات 900 والهامش 95.22 والربح الأمثل 18,329.89 "
        "والمرجع 5% والمتوقع 972."
    )
    assert report.passed is True
    assert set(report.provenance_tags.values()) == {
        ProvenanceType.USER_DATA,
        ProvenanceType.COMPUTED,
        ProvenanceType.OPTIMIZED,
        ProvenanceType.SOURCED,
        ProvenanceType.ESTIMATED,
    }


# ---------------------------------------------------------------------------
# The Critic pass
# ---------------------------------------------------------------------------


def test_critic_blocks_scaling_ads_when_capacity_is_binding() -> None:
    report = verify(
        "Double your ad budget next month to catch up with demand.",
        binding_constraints=["monthly_fulfilment_capacity_orders"],
    )
    assert report.critic_passed is False
    assert report.passed is False
    assert any("CAPACITY_CONTRADICTION" in issue for issue in report.critic_issues)


def test_critic_blocks_scaling_ads_when_working_capital_is_binding() -> None:
    report = verify(
        "زوّد ميزانية الإعلانات الشهر الجاي عشان تجيب طلبات أكتر.",
        binding_constraints=["working_capital_limit"],
    )
    assert report.critic_passed is False
    assert any("CASHFLOW_CONTRADICTION" in issue for issue in report.critic_issues)


def test_critic_blocks_spending_more_while_orders_lose_money() -> None:
    report = verify(
        "صافي هامش الطلب -3.10 جنيه. ارفع ميزانية الإعلانات عشان تزود الطلبات.",
        pool={"engine:net_margin_per_order": -3.10},
    )
    assert report.critic_passed is False
    assert any("NEGATIVE_MARGIN_CONTRADICTION" in issue for issue in report.critic_issues)


def test_critic_blocks_promises_of_certainty_but_not_the_word_confirmation() -> None:
    overclaim = verify("This plan is guaranteed to add 900 orders.")
    assert overclaim.critic_passed is False
    assert any("CERTAINTY_OVERCLAIM" in issue for issue in overclaim.critic_issues)

    # "تأكيد" (confirmation) contains "أكيد" (certain) and must not be flagged.
    clean = verify("أكّد كل طلب على واتساب خلال 15 دقيقة قبل الشحن.")
    assert clean.critic_passed is True, clean.critic_issues


def test_critic_advisory_does_not_fail_the_gate() -> None:
    report = verify(
        "The optimal plan nets 18,329.89 USD.",
        binding_constraints=["total_budget_max"],
    )
    assert report.passed is True
    assert report.critic_passed is True
    assert any("BINDING_CONSTRAINT_NOT_MENTIONED" in issue for issue in report.critic_issues)


def test_critic_only_entry_point_returns_readable_findings() -> None:
    issues = DeterministicTrustVerifier.run_critic_pass(
        response_text="Increase your ad budget to 50,000 this month.",
        binding_constraints=["monthly_fulfilment_capacity_orders"],
    )
    assert any("CAPACITY_CONTRADICTION" in issue for issue in issues)
