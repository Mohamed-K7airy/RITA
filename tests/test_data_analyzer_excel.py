"""Tests for `core/data/analyzer.py` CSV + Excel ingestion (Owner: جشوا).

Fixture: `tests/fixtures/sample_clothing_store.xlsx` — a synthetic Egyptian clothing
store export for Nov 2026: 400 orders / 638 line items, Arabic headers, a phone column,
a few dirty cells ("1,240.00" as text, two blank quantities, one dd/mm/yyyy date).
Keep it in `tests/fixtures/` so the suite never reads a path outside the repo.
"""

from __future__ import annotations

from pathlib import Path

import polars as pl
import pytest

from core.contracts.data import DataAnalysisResult
from core.data.analyzer import SalesDataAnalyzer, _parse_number

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "sample_clothing_store.xlsx"
PHONE_COLUMN = "رقم الموبايل"
ORDER_COLUMN = "كود الطلب"
SKU_COLUMN = "كود المنتج"


def _analyze_xlsx_fixture() -> tuple[DataAnalysisResult, pl.DataFrame]:
    frame = pl.read_excel(FIXTURE, infer_schema_length=0)
    result = SalesDataAnalyzer().analyze_sales_file(
        file_bytes=FIXTURE.read_bytes(),
        filename=FIXTURE.name,
        business_id="biz_xlsx",
        niche="ecommerce",
    )
    return result, frame


def test_excel_ingestion_computes_aggregates_and_drops_pii() -> None:
    result, frame = _analyze_xlsx_fixture()

    # The fixture is a multi-line export: 638 line items across 400 orders.
    # The analyzer aggregates per line (the baseline behaviour), so rows_processed and
    # monthly_orders both count lines. Per-order AOV is a separate, later change.
    assert frame.height == 638
    assert frame[ORDER_COLUMN].n_unique() == 400
    assert result.rows_processed == 638
    assert result.filename == FIXTURE.name

    facts = {fact.key: fact.value for fact in result.facts}
    assert facts["monthly_orders"] == 638
    assert facts["avg_order_value"] == pytest.approx(533.58)
    assert facts["cod_return_rate"] == pytest.approx(0.174)

    # PII: the phone column is dropped, recorded, and never leaks into the result.
    assert result.pii_columns_dropped == [PHONE_COLUMN]
    dumped = result.model_dump_json()
    for phone in frame[PHONE_COLUMN].to_list():
        assert phone not in dumped

    # Per-SKU contribution margin: 8 SKUs, arithmetic consistent with the contract.
    assert len(result.sku_margins) == 8
    assert [margin.sku for margin in result.sku_margins] == sorted(
        frame[SKU_COLUMN].unique().to_list()
    )
    for margin in result.sku_margins:
        delivered = 1 - margin.return_rate
        expected_cm = (margin.gross_revenue - margin.cogs_total) * delivered
        assert margin.total_contribution_margin == pytest.approx(expected_cm, abs=0.02)
        assert 0.0 <= margin.return_rate <= 1.0

    top = max(result.sku_margins, key=lambda margin: margin.gross_revenue)
    assert top.sku == "DR-SUM-01"
    assert top.gross_revenue == pytest.approx(82850.91)
    assert top.units_sold == 136
    assert top.return_rate == pytest.approx(0.157)

    worst_returns = max(result.sku_margins, key=lambda margin: margin.return_rate)
    assert worst_returns.sku == "DR-SUM-03"
    assert worst_returns.return_rate == pytest.approx(0.3226)

    # Benchmarks still attach for the requested niche.
    assert len(result.matched_benchmarks) == 2
    assert {benchmark.niche for benchmark in result.matched_benchmarks} == {"ecommerce"}


def test_excel_and_csv_paths_agree_on_the_same_rows(tmp_path: Path) -> None:
    """The same rows give the same numbers whether they arrive as .xlsx or .csv."""
    csv_path = tmp_path / "sample_clothing_store.csv"
    pl.read_excel(FIXTURE, infer_schema_length=0).write_csv(csv_path)

    analyzer = SalesDataAnalyzer()
    from_xlsx = analyzer.analyze_sales_file(
        file_bytes=FIXTURE.read_bytes(), filename=FIXTURE.name, business_id="biz_same"
    )
    from_csv = analyzer.analyze_sales_file(
        file_bytes=csv_path.read_bytes(), filename=csv_path.name, business_id="biz_same"
    )

    assert from_csv.rows_processed == from_xlsx.rows_processed == 638
    assert [(fact.key, fact.value) for fact in from_csv.facts] == [
        (fact.key, fact.value) for fact in from_xlsx.facts
    ]
    assert [margin.model_dump() for margin in from_csv.sku_margins] == [
        margin.model_dump() for margin in from_xlsx.sku_margins
    ]
    assert from_csv.pii_columns_dropped == from_xlsx.pii_columns_dropped == [PHONE_COLUMN]


def test_csv_baseline_still_works() -> None:
    """The CSV path keeps the exact numbers the existing team test expects."""
    csv_bytes = (
        b"customer_name,phone,sku,qty,order_total,cogs,status\n"
        b"Mohamed Ali,01099887766,SKU_A,1,800,300,delivered\n"
        b"Sara Hassan,01122334455,SKU_A,1,800,300,delivered\n"
        b"Omar Tarek,01233445566,SKU_B,2,1000,250,returned\n"
        b"Mona Adel,01544556677,SKU_B,2,1000,250,delivered\n"
    )
    result = SalesDataAnalyzer().analyze_sales_file(
        file_bytes=csv_bytes, filename="orders.csv", business_id="biz_csv", niche="ecommerce"
    )

    assert "customer_name" in result.pii_columns_dropped
    assert "phone" in result.pii_columns_dropped
    facts = {fact.key: fact.value for fact in result.facts}
    assert facts["monthly_orders"] == 4
    assert facts["avg_order_value"] == 900.0
    assert facts["cod_return_rate"] == 0.25
    assert len(result.sku_margins) == 2
    assert result.sku_margins[0].sku == "SKU_A"
    assert result.sku_margins[0].contribution_margin_per_unit == 500.0
    assert len(result.matched_benchmarks) >= 1


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("1,240.00", 1240.0),
        ("١٬٢٤٠٫٥٠", 1240.5),
        ("٢٥٠", 250.0),
        ("1 200", 1200.0),
        ("1,200 ج.م", 1200.0),
        ("EGP 1,200", 1200.0),
        ("(500)", -500.0),
        ("500-", -500.0),
        ("", None),
        ("-", None),
        ("غير متاح", None),
        (None, None),
    ],
)
def test_parse_number_cleans_dirty_cells(raw: object, expected: float | None) -> None:
    parsed = _parse_number(raw)
    if expected is None:
        assert parsed is None
    else:
        assert parsed == pytest.approx(expected)


def test_unsupported_extension_is_rejected() -> None:
    with pytest.raises(ValueError, match="Unsupported file type"):
        SalesDataAnalyzer().analyze_sales_file(
            file_bytes=b"whatever", filename="orders.xls", business_id="biz_bad"
        )
