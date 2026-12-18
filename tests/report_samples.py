"""Builders shared by the report tests."""

from __future__ import annotations

from datetime import UTC, date, datetime

from core.contracts.common import BilingualText, Currency, FactUnit, Locale, ProvenanceType
from core.contracts.facts import BusinessProfileSnapshot, CanonicalFactKey, Fact
from core.contracts.playbooks_and_trust import TrustVerificationReport
from core.contracts.tools import ReportPayload
from core.engine import compute
from core.engine.profile_input import build_request
from core.reports import build_document
from core.reports.payload import ReportDocument

SUMMARY = BilingualText(
    en="The business keeps 170.00 EGP per order after returns, which covers its fixed "
    "costs at 47.06 orders a month.",
    ar="النشاط يحتفظ بـ 170.00 EGP لكل طلب بعد المرتجعات، ويغطي تكاليفه الثابتة عند "
    "47.06 طلب شهريًا.",
)


def _fact(key: CanonicalFactKey, value, unit: FactUnit, currency: Currency | None = None) -> Fact:
    return Fact(
        business_id="biz-1",
        key=key.value,
        value=value,
        unit=unit,
        currency=currency,
        provenance_type=ProvenanceType.USER_DATA,
        source_ref="user:onboarding",
        as_of=date(2026, 12, 15),
    )


def demo_profile() -> BusinessProfileSnapshot:
    profile = BusinessProfileSnapshot(
        business_id="biz-1",
        name="متجر النور",
        currency=Currency.EGP,
        locale=Locale.AR,
    )
    return profile.upsert_facts(
        [
            _fact(CanonicalFactKey.AVG_ORDER_VALUE, 500.0, FactUnit.CURRENCY, Currency.EGP),
            _fact(CanonicalFactKey.COGS_PER_ORDER, 200.0, FactUnit.CURRENCY, Currency.EGP),
            _fact(CanonicalFactKey.SHIPPING_COST_PER_ORDER, 50.0, FactUnit.CURRENCY, Currency.EGP),
            _fact(CanonicalFactKey.COD_FEE_PER_ORDER, 10.0, FactUnit.CURRENCY, Currency.EGP),
            _fact(CanonicalFactKey.COD_RETURN_RATE, 0.2, FactUnit.RATIO),
            _fact(CanonicalFactKey.RETURN_SHIPPING_LOSS, 60.0, FactUnit.CURRENCY, Currency.EGP),
            _fact(CanonicalFactKey.MONTHLY_ORDERS, 100, FactUnit.COUNT),
            _fact(CanonicalFactKey.MONTHLY_AD_BUDGET, 5000.0, FactUnit.CURRENCY, Currency.EGP),
            _fact(CanonicalFactKey.FIXED_MONTHLY_COSTS, 8000.0, FactUnit.CURRENCY, Currency.EGP),
            _fact(CanonicalFactKey.GROSS_MARGIN_RATIO, 0.6, FactUnit.RATIO),
            _fact(CanonicalFactKey.REPEAT_PURCHASE_RATE, 0.3, FactUnit.RATIO),
            _fact(CanonicalFactKey.BLENDED_CAC, 150.0, FactUnit.CURRENCY, Currency.EGP),
        ]
    )


def demo_payload() -> ReportPayload:
    profile = demo_profile()
    return ReportPayload(
        business_id="biz-1",
        session_id="sess-1",
        locale=Locale.AR,
        currency=Currency.EGP,
        generated_at=datetime(2026, 12, 16, 20, 30, tzinfo=UTC),
        profile_snapshot=profile,
        financial_result=compute(build_request(profile)),
        executive_summary="the model's own one-line summary",
        trust_report=TrustVerificationReport(
            passed=True, verified_numbers=12, unverified_numbers=0
        ),
    )


def demo_document(**overrides) -> ReportDocument:
    values = {
        "summary": SUMMARY,
        "country_code": "EG",
        "playbook_step": BilingualText(
            en="Step 1: confirm the COD fee with the courier.",
            ar="أولًا: تأكيد رسوم الدفع عند الاستلام مع شركة الشحن.",
        ),
        "allowed_literals": ["1"],
    }
    values.update(overrides)
    return build_document(demo_payload(), **values)
