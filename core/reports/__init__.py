"""core/reports — bilingual PDF and Word reports. Owners: عمر حسين (+ محمد طاهر ومحمود عمرو).

A number reaches a report only through `ReportNumber`, which requires a value, a
date, a source and a version. `export_document` renders that document to PDF
(Playwright) and Word (docxtpl) in Arabic and English, and `verify` checks that
all four outputs carry the same numbers.
"""

from __future__ import annotations

from core.reports.document import build_document
from core.reports.docx import read_docx_text, render_docx
from core.reports.export import ExportedReport, export_document, export_to_dir
from core.reports.html import render_html
from core.reports.localization import country_name, currency_name
from core.reports.numbers import (
    NumberKind,
    format_count,
    format_money,
    format_multiple,
    format_percent,
    isolate,
    number_tokens,
    strip_bidi,
)
from core.reports.payload import (
    ReportDocument,
    ReportNumber,
    ReportParagraph,
    ReportRow,
    ReportTable,
    UnsourcedNumberError,
)
from core.reports.pdf import PdfRendererUnavailable, is_available, render_pdf
from core.reports.verify import (
    assert_same_numbers,
    check_outputs,
    expected_tokens,
    pdf_text,
    tokens,
)

__all__ = [
    "ExportedReport",
    "NumberKind",
    "PdfRendererUnavailable",
    "ReportDocument",
    "ReportNumber",
    "ReportParagraph",
    "ReportRow",
    "ReportTable",
    "UnsourcedNumberError",
    "assert_same_numbers",
    "build_document",
    "check_outputs",
    "country_name",
    "currency_name",
    "expected_tokens",
    "export_document",
    "export_to_dir",
    "format_count",
    "format_money",
    "format_multiple",
    "format_percent",
    "is_available",
    "isolate",
    "number_tokens",
    "pdf_text",
    "read_docx_text",
    "render_docx",
    "render_html",
    "render_pdf",
    "strip_bidi",
    "tokens",
]
