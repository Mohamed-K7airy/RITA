"""Word rendering through docxtpl.

docxtpl fills the skeleton from `core/reports/templates.py` with the title, the
meta line and the prose; the tables are built with python-docx and inserted at
the template's anchor, because Word cannot nest Jinja row loops across a
variable number of tables. Both paths print numbers through
`ReportNumber.formatted`, so the Word file and the PDF carry the same strings.
"""

from __future__ import annotations

import io

from docx import Document
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor
from docxtpl import DocxTemplate

from core.contracts.common import Locale
from core.reports.html import meta_line
from core.reports.localization import REPORT_TITLES
from core.reports.numbers import isolate, isolate_numbers
from core.reports.payload import ReportDocument
from core.reports.templates import (
    TABLES_ANCHOR,
    add_paragraph,
    build_template,
    set_paragraph_bidi,
    set_run_rtl,
    set_table_rtl,
)

APPENDIX = {
    Locale.EN: ("Sources", ["Number", "As of", "Source", "Version"]),
    Locale.AR: ("المصادر", ["الرقم", "بتاريخ", "المصدر", "الإصدار"]),
}


def _find_anchor(document):
    for paragraph in document.paragraphs:
        if paragraph.text.strip() == TABLES_ANCHOR:
            return paragraph
    raise RuntimeError("the Word template has no tables anchor")


def _style_cell(cell, value: str, rtl: bool, bold: bool = False) -> None:
    paragraph = cell.paragraphs[0]
    run = paragraph.add_run(value)
    run.bold = bold
    if rtl:
        set_paragraph_bidi(paragraph)
        set_run_rtl(run)


def _insert_table(document, header: list[str], rows: list[list[str]], rtl: bool, anchor):
    table = document.add_table(rows=1 + len(rows), cols=len(header))
    table.style = "Table Grid"
    if rtl:
        set_table_rtl(table)
    for i in range(len(header)):
        _style_cell(table.cell(0, i), header[i], rtl, bold=True)
    for i in range(len(rows)):
        for j in range(len(header)):
            _style_cell(table.cell(i + 1, j), rows[i][j], rtl)
    if anchor is None:
        return table
    anchor._p.addprevious(table._tbl)
    return table


def render_docx(document: ReportDocument, locale: Locale) -> bytes:
    """Render one locale of the report as a Word document."""
    rtl = locale == Locale.AR
    template = DocxTemplate(io.BytesIO(build_template(locale)))
    template.render(
        {
            "title": REPORT_TITLES[locale],
            "meta": meta_line(document, locale),
            "business_name": document.business_name.for_locale(locale),
            "headline_rows": [
                [label, isolate(value)] for label, value in document.headline(locale)
            ],
            "paragraphs": [
                [
                    p.heading.for_locale(locale),
                    isolate_numbers(p.body.for_locale(locale)),
                ]
                for p in document.paragraphs
            ],
        }
    )
    doc = template.docx

    anchor = _find_anchor(doc)
    for table in document.tables:
        heading = add_paragraph(doc, table.title.for_locale(locale), 12.5, True, False, rtl)
        anchor._p.addprevious(heading._p)
        rows = [
            [cells[0]] + [isolate(value) for value in cells[1:]]
            for cells in document.table_rows(table, locale)
        ]
        _insert_table(
            doc,
            [column.for_locale(locale) for column in table.columns],
            rows,
            rtl,
            anchor,
        )
    anchor._p.getparent().remove(anchor._p)

    heading, headers = APPENDIX[locale]
    add_paragraph(doc, heading, 12.5, True, False, rtl)
    _insert_table(
        doc,
        headers,
        [
            [row[0], isolate(row[1]), row[2], isolate(row[3])]
            for row in document.source_rows(locale)
        ],
        rtl,
        None,
    )

    footer = doc.add_paragraph()
    footer_run = footer.add_run(isolate(document.report_id))
    footer_run.font.size = Pt(8.5)
    footer_run.font.color.rgb = RGBColor(0x6B, 0x72, 0x80)
    if rtl:
        set_paragraph_bidi(footer)
        set_run_rtl(footer_run)

    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


def read_docx_text(docx_bytes: bytes) -> str:
    """All text in a Word file, paragraphs and tables."""
    doc = Document(io.BytesIO(docx_bytes))
    parts = [paragraph.text for paragraph in doc.paragraphs]
    for table in doc.tables:
        for row in table.rows:
            for cell in row.cells:
                parts.append(cell.text)
    return "\n".join(parts)


def docx_is_rtl(docx_bytes: bytes) -> bool:
    """True when the document's page direction is right-to-left."""
    doc = Document(io.BytesIO(docx_bytes))
    return doc.sections[0]._sectPr.find(qn("w:bidi")) is not None
