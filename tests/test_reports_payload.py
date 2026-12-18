"""The report payload's rejection rules.

A number needs a value, a date, a source and a version, and free text cannot
carry a figure that no source backs.
"""

from datetime import date

import pytest
from pydantic import ValidationError

from core.contracts.common import BilingualText, Currency, Locale
from core.reports.numbers import NumberKind
from core.reports.payload import (
    ReportDocument,
    ReportNumber,
    ReportParagraph,
    ReportRow,
    ReportTable,
    UnsourcedNumberError,
)

LABEL = BilingualText(en="Net margin per order", ar="صافي الهامش للطلب")


def number(**overrides) -> ReportNumber:
    values = {
        "key": "engine.net_margin_per_order",
        "label": LABEL,
        "value": 170.0,
        "kind": NumberKind.CURRENCY,
        "currency": Currency.EGP,
        "as_of": date(2026, 12, 16),
        "source": "core.engine.unit_economics:net_margin@1.0.0",
        "version": 1,
    }
    values.update(overrides)
    return ReportNumber(**values)


def document(**overrides) -> ReportDocument:
    values = {
        "report_id": "rpt_abc123",
        "business_name": BilingualText(en="Nour Store", ar="متجر النور"),
        "currency": Currency.EGP,
        "generated_at": "2026-12-16T20:30:00Z",
        "numbers": [number()],
        "headline_keys": ["engine.net_margin_per_order"],
    }
    values.update(overrides)
    return ReportDocument(**values)


def test_a_complete_number_is_accepted() -> None:
    assert number().formatted() == "170.00 EGP"


@pytest.mark.parametrize(
    "field",
    ["value", "as_of", "source", "version", "label", "kind", "key"],
)
def test_a_number_without_one_required_field_is_rejected(field: str) -> None:
    values = {
        "key": "engine.x",
        "label": LABEL,
        "value": 1.0,
        "kind": NumberKind.COUNT,
        "currency": None,
        "as_of": date(2026, 12, 16),
        "source": "core.engine:test@1.0.0",
        "version": 1,
    }
    values.pop(field)
    with pytest.raises(ValidationError):
        ReportNumber(**values)


def test_a_blank_source_is_rejected() -> None:
    with pytest.raises(ValidationError):
        number(source="   ")


def test_a_version_below_one_is_rejected() -> None:
    with pytest.raises(ValidationError):
        number(version=0)


def test_a_non_finite_value_is_rejected() -> None:
    with pytest.raises(ValidationError):
        number(value=float("nan"))


def test_currency_number_needs_a_currency() -> None:
    with pytest.raises(ValidationError):
        number(currency=None)


def test_non_currency_number_must_not_carry_a_currency() -> None:
    with pytest.raises(ValidationError):
        number(kind=NumberKind.PERCENT, currency=Currency.EGP)


def test_duplicate_keys_are_rejected() -> None:
    with pytest.raises(ValidationError):
        document(numbers=[number(), number()])


def test_headline_key_must_be_registered() -> None:
    with pytest.raises(ValidationError):
        document(headline_keys=["engine.missing"])


def test_table_key_must_be_registered() -> None:
    table = ReportTable(
        title=BilingualText(en="Unit economics", ar="اقتصاديات الطلب"),
        columns=[BilingualText(en="Metric", ar="البند"), BilingualText(en="Value", ar="القيمة")],
        rows=[ReportRow(label=LABEL, keys=["engine.not_registered"])],
    )
    with pytest.raises(ValidationError):
        document(tables=[table])


def test_a_registered_number_that_is_not_shown_is_rejected() -> None:
    extra = number(key="engine.other", value=1.0, kind=NumberKind.COUNT, currency=None)
    with pytest.raises(ValidationError):
        document(numbers=[number(), extra])


def test_table_columns_must_match_the_row() -> None:
    with pytest.raises(ValidationError):
        ReportTable(
            title=BilingualText(en="T", ar="ت"),
            columns=[BilingualText(en="A", ar="أ"), BilingualText(en="B", ar="ب")],
            rows=[ReportRow(label=LABEL, keys=["engine.a", "engine.b"])],
        )


def test_prose_with_an_unsourced_number_is_rejected() -> None:
    paragraph = ReportParagraph(
        heading=BilingualText(en="Summary", ar="الملخص"),
        body=BilingualText(
            en="The business keeps 170.00 EGP per order, up from 4,500.00 EGP.",
            ar="النشاط يحتفظ بـ 170.00 EGP لكل طلب.",
        ),
    )
    with pytest.raises(UnsourcedNumberError) as error:
        document(paragraphs=[paragraph])
    assert "4,500.00" in error.value.offenders


def test_prose_with_the_registered_number_is_accepted() -> None:
    paragraph = ReportParagraph(
        heading=BilingualText(en="Summary", ar="الملخص"),
        body=BilingualText(
            en="The business keeps 170.00 EGP per order.",
            ar="النشاط يحتفظ بـ 170.00 EGP لكل طلب.",
        ),
    )
    assert document(paragraphs=[paragraph]).report_id == "rpt_abc123"


def test_prose_with_a_differently_formatted_number_is_rejected() -> None:
    paragraph = ReportParagraph(
        heading=BilingualText(en="Summary", ar="الملخص"),
        body=BilingualText(en="The business keeps 170 EGP per order.", ar="النشاط."),
    )
    with pytest.raises(UnsourcedNumberError):
        document(paragraphs=[paragraph])


def test_arabic_indic_digits_do_not_slip_through() -> None:
    paragraph = ReportParagraph(
        heading=BilingualText(en="Summary", ar="الملخص"),
        body=BilingualText(en="Summary.", ar="النشاط يحتفظ بـ ٤٥٠٠ جنيه لكل طلب."),
    )
    with pytest.raises(UnsourcedNumberError) as error:
        document(paragraphs=[paragraph])
    assert "4500" in error.value.offenders


def test_allowed_literals_cover_step_numbers() -> None:
    paragraph = ReportParagraph(
        heading=BilingualText(en="Next steps", ar="الخطوات القادمة"),
        body=BilingualText(en="Step 1: call the courier.", ar="أولًا: اتصل بالشريك."),
    )
    with pytest.raises(UnsourcedNumberError):
        document(paragraphs=[paragraph])
    assert document(paragraphs=[paragraph], allowed_literals=["1"]).report_id


def test_source_rows_carry_date_source_and_version() -> None:
    rows = document().source_rows(Locale.EN)
    assert rows == [
        [
            "Net margin per order",
            "2026-12-16",
            "core.engine.unit_economics:net_margin@1.0.0",
            "1",
        ]
    ]
