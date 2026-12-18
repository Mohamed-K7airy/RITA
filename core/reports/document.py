"""Build a ReportDocument from the orchestrator's ReportPayload and the engine result.

Every number keeps the provenance it already carries: engine numbers take their
`source_ref` from `FinancialComputeResult.sources` plus the engine version, and
fact numbers take `source_ref`, `as_of` and `version` from the `Fact` itself.
"""

from __future__ import annotations

from datetime import date

from core.contracts.common import BilingualText
from core.contracts.facts import BusinessProfileSnapshot
from core.contracts.tools import ReportPayload as OrchestratorReportPayload
from core.reports.numbers import NumberKind
from core.reports.payload import (
    ReportDocument,
    ReportNumber,
    ReportParagraph,
    ReportRow,
    ReportTable,
)

LABELS = {
    "net_margin_per_order": BilingualText(en="Net margin per order", ar="صافي الهامش للطلب"),
    "contribution_margin_per_order": BilingualText(
        en="Contribution margin per delivered order", ar="هامش المساهمة للطلب المُسلَّم"
    ),
    "cod_return_loss_per_order": BilingualText(
        en="COD return loss per order", ar="خسارة المرتجعات لكل طلب"
    ),
    "breakeven_cpa": BilingualText(en="Break-even CPA", ar="تكلفة الاكتساب عند التعادل"),
    "breakeven_roas": BilingualText(en="Break-even ROAS", ar="العائد على الإعلان عند التعادل"),
    "monthly_revenue": BilingualText(en="Monthly revenue", ar="الإيراد الشهري"),
    "monthly_contribution_margin": BilingualText(
        en="Monthly contribution margin", ar="هامش المساهمة الشهري"
    ),
    "monthly_net_profit": BilingualText(en="Monthly net profit", ar="صافي الربح الشهري"),
    "breakeven_orders": BilingualText(en="Break-even orders", ar="عدد الطلبات عند التعادل"),
    "breakeven_revenue": BilingualText(en="Break-even revenue", ar="إيراد التعادل"),
    "ltv": BilingualText(en="Customer lifetime value", ar="القيمة الدائمة للعميل"),
    "ltv_to_cac": BilingualText(en="LTV to CAC", ar="القيمة الدائمة إلى تكلفة الاكتساب"),
    "cac_payback_orders": BilingualText(
        en="CAC payback (orders)", ar="استرداد تكلفة الاكتساب (طلبات)"
    ),
    "runway_months": BilingualText(en="Cash runway (months)", ar="مدى السيولة (شهور)"),
    "scenario_pessimistic": BilingualText(en="Pessimistic scenario", ar="السيناريو المتشائم"),
    "scenario_base": BilingualText(en="Base scenario", ar="السيناريو الأساسي"),
    "scenario_optimistic": BilingualText(en="Optimistic scenario", ar="السيناريو المتفائل"),
    "gross_margin_ratio": BilingualText(en="Gross margin ratio", ar="نسبة هامش الربح الإجمالي"),
    "cod_return_rate": BilingualText(en="COD return rate", ar="نسبة مرتجعات الدفع عند الاستلام"),
    "repeat_purchase_rate": BilingualText(en="Repeat purchase rate", ar="معدل إعادة الشراء"),
    "avg_order_value": BilingualText(en="Average order value", ar="متوسط قيمة الطلب"),
    "cogs_per_order": BilingualText(en="Cost of goods per order", ar="تكلفة البضاعة للطلب"),
    "monthly_orders": BilingualText(en="Monthly orders", ar="عدد الطلبات الشهري"),
    "monthly_ad_budget": BilingualText(en="Monthly ad budget", ar="ميزانية الإعلانات الشهرية"),
    "fixed_monthly_costs": BilingualText(en="Fixed monthly costs", ar="التكاليف الشهرية الثابتة"),
}

ENGINE_KINDS = {
    "net_margin_per_order": NumberKind.CURRENCY,
    "contribution_margin_per_order": NumberKind.CURRENCY,
    "cod_return_loss_per_order": NumberKind.CURRENCY,
    "breakeven_cpa": NumberKind.CURRENCY,
    "breakeven_roas": NumberKind.MULTIPLE,
    "monthly_revenue": NumberKind.CURRENCY,
    "monthly_contribution_margin": NumberKind.CURRENCY,
    "monthly_net_profit": NumberKind.CURRENCY,
    "breakeven_orders": NumberKind.COUNT,
    "breakeven_revenue": NumberKind.CURRENCY,
    "ltv": NumberKind.CURRENCY,
    "ltv_to_cac": NumberKind.MULTIPLE,
    "cac_payback_orders": NumberKind.COUNT,
    "runway_months": NumberKind.COUNT,
}

FACT_KINDS = {
    "gross_margin_ratio": NumberKind.PERCENT,
    "cod_return_rate": NumberKind.PERCENT,
    "repeat_purchase_rate": NumberKind.PERCENT,
    "avg_order_value": NumberKind.CURRENCY,
    "cogs_per_order": NumberKind.CURRENCY,
    "monthly_orders": NumberKind.COUNT,
    "monthly_ad_budget": NumberKind.CURRENCY,
    "fixed_monthly_costs": NumberKind.CURRENCY,
}

# Extended contract fields that default to 0.0 when a caller builds a minimal
# FinancialComputeResult outside `core.engine.compute`. Never render an unset
# default as a computed zero.
_EXTENDED_DEFAULT_ZERO_FIELDS = frozenset(
    {
        "monthly_revenue",
        "delivered_orders",
        "contribution_margin_per_order",
        "monthly_contribution_margin",
    }
)


def _sources(result) -> dict[str, str]:
    """Per-number sources from the engine result, empty for a plain contract result."""
    return getattr(result, "sources", None) or {}


def _engine_version(result) -> int:
    """Major version of the engine that produced these numbers."""
    version = getattr(result, "engine_version", "") or "1.0.0"
    return int(str(version).split(".")[0])


def _engine_number(result, name: str, value, as_of: date) -> ReportNumber:
    kind = ENGINE_KINDS[name]
    return ReportNumber(
        key=f"engine.{name}",
        label=LABELS[name],
        value=value,
        kind=kind,
        currency=result.currency if kind == NumberKind.CURRENCY else None,
        as_of=as_of,
        source=_sources(result).get(f"engine:{name}")
        or f"core.engine:{name}@{_engine_version(result)}.0.0",
        version=_engine_version(result),
    )


def _fact_numbers(profile: BusinessProfileSnapshot) -> list[ReportNumber]:
    numbers: list[ReportNumber] = []
    for name, kind in FACT_KINDS.items():
        fact = profile.facts.get(name)
        if fact is None or not isinstance(fact.value, (int, float)):
            continue
        numbers.append(
            ReportNumber(
                key=f"fact.{name}",
                label=LABELS[name],
                value=fact.value,
                kind=kind,
                currency=fact.currency if kind == NumberKind.CURRENCY else None,
                as_of=fact.as_of,
                source=fact.source_ref,
                version=fact.version,
                provenance_type=fact.provenance_type,
            )
        )
    return numbers


def _label_for(key: str) -> BilingualText:
    """The bilingual label for a registered key such as `engine.ltv`."""
    return LABELS[key.split(".", 1)[1]]


def _value_table(
    title_en: str, title_ar: str, row_keys: list[str], registered: set[str]
) -> ReportTable | None:
    """A two-column table of registered numbers, or None when none of them exist."""
    rows = [ReportRow(label=_label_for(key), keys=[key]) for key in row_keys if key in registered]
    if not rows:
        return None
    return ReportTable(
        title=BilingualText(en=title_en, ar=title_ar),
        columns=[
            BilingualText(en="Metric", ar="البند"),
            BilingualText(en="Value", ar="القيمة"),
        ],
        rows=rows,
    )


def build_document(
    payload: OrchestratorReportPayload,
    *,
    summary: BilingualText,
    country_code: str | None = None,
    playbook_step: BilingualText | None = None,
    allowed_literals: list[str] | None = None,
) -> ReportDocument:
    """Assemble the bilingual report document from a verified orchestrator payload."""
    result = payload.financial_result
    if result is None:
        raise ValueError("a report needs a financial result; run the compute stage first")
    as_of = payload.generated_at.date()

    numbers: list[ReportNumber] = []
    has_engine_version = bool(getattr(result, "engine_version", ""))
    fields_set = getattr(result, "model_fields_set", set())
    for name in ENGINE_KINDS:
        if (
            name in _EXTENDED_DEFAULT_ZERO_FIELDS
            and not has_engine_version
            and name not in fields_set
        ):
            continue
        value = getattr(result, name, None)
        if value is None:
            continue
        numbers.append(_engine_number(result, name, value, as_of))
    for name, value in (
        ("scenario_pessimistic", result.scenarios.pessimistic),
        ("scenario_base", result.scenarios.base),
        ("scenario_optimistic", result.scenarios.optimistic),
    ):
        numbers.append(
            ReportNumber(
                key=f"engine.{name}",
                label=LABELS[name],
                value=value,
                kind=NumberKind.CURRENCY,
                currency=result.currency,
                as_of=as_of,
                source=_sources(result).get(f"engine:{name}")
                or f"core.engine:scenarios@{_engine_version(result)}.0.0",
                version=_engine_version(result),
            )
        )
    numbers.extend(_fact_numbers(payload.profile_snapshot))
    keys = {number.key for number in numbers}

    tables: list[ReportTable] = []
    for table in (
        _value_table(
            "Profile inputs", "مدخلات النشاط", [f"fact.{name}" for name in FACT_KINDS], keys
        ),
        _value_table(
            "Unit economics",
            "اقتصاديات الطلب",
            [
                "engine.contribution_margin_per_order",
                "engine.cod_return_loss_per_order",
                "engine.net_margin_per_order",
                "engine.monthly_revenue",
                "engine.monthly_contribution_margin",
                "engine.monthly_net_profit",
            ],
            keys,
        ),
        _value_table(
            "Break-even",
            "نقطة التعادل",
            [
                "engine.breakeven_cpa",
                "engine.breakeven_roas",
                "engine.breakeven_orders",
                "engine.breakeven_revenue",
            ],
            keys,
        ),
        _value_table(
            "Customer economics",
            "اقتصاديات العميل",
            [
                "engine.ltv",
                "engine.ltv_to_cac",
                "engine.cac_payback_orders",
                "engine.runway_months",
            ],
            keys,
        ),
    ):
        if table is not None:
            tables.append(table)

    tables.append(
        ReportTable(
            title=BilingualText(en="Scenarios", ar="السيناريوهات"),
            columns=[
                BilingualText(en="Scenario", ar="السيناريو"),
                BilingualText(en="Monthly net profit", ar="صافي الربح الشهري"),
            ],
            rows=[
                ReportRow(label=LABELS[name], keys=[f"engine.{name}"])
                for name in ("scenario_pessimistic", "scenario_base", "scenario_optimistic")
            ],
        )
    )

    headline = [
        key
        for key in (
            "engine.net_margin_per_order",
            "engine.monthly_net_profit",
            "engine.breakeven_cpa",
            "engine.breakeven_roas",
        )
        if key in keys
    ]

    paragraphs = [
        ReportParagraph(heading=BilingualText(en="Summary", ar="الملخص"), body=summary)
    ]
    if playbook_step is not None:
        paragraphs.append(
            ReportParagraph(
                heading=BilingualText(en="Next steps", ar="الخطوات القادمة"),
                body=playbook_step,
            )
        )

    name = payload.profile_snapshot.name or "Business"
    return ReportDocument(
        report_id=payload.report_id,
        business_name=BilingualText(en=name, ar=name),
        currency=payload.currency,
        generated_at=payload.generated_at,
        numbers=numbers,
        headline_keys=headline,
        tables=tables,
        paragraphs=paragraphs,
        country_code=country_code,
        allowed_literals=allowed_literals or [],
    )
