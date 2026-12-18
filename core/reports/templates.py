"""Word templates for the two report languages.

docxtpl fills these skeletons; the right-to-left settings Word needs for Arabic
(bidi paragraphs, rtl runs, a right-to-left table direction) are baked in here.
OOXML cares about the order of properties inside `pPr`, `rPr`, `tblPr` and
`sectPr`, so every element is inserted before its documented successors rather
than appended; appended elements are ignored by some readers.
"""

from __future__ import annotations

import io

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor

from core.contracts.common import Locale

LATIN_FONT = "Noto Sans"
ARABIC_FONT = "Noto Naskh Arabic"

TABLES_ANCHOR = "@@TABLES@@"

HEADERS = {
    Locale.EN: ("Metric", "Value"),
    Locale.AR: ("البند", "القيمة"),
}

PPR_AFTER_BIDI = (
    "w:adjustRightInd",
    "w:snapToGrid",
    "w:spacing",
    "w:ind",
    "w:contextualSpacing",
    "w:mirrorIndents",
    "w:suppressOverlap",
    "w:jc",
    "w:textDirection",
    "w:textAlignment",
    "w:textboxTightWrap",
    "w:outlineLvl",
    "w:divId",
    "w:cnfStyle",
    "w:rPr",
    "w:sectPr",
    "w:pPrChange",
)

RPR_AFTER_RTL = ("w:cs", "w:em", "w:lang", "w:eastAsianLayout", "w:specVanish", "w:oMath")

TBLPR_AFTER_BIDI_VISUAL = (
    "w:tblStyleRowBandSize",
    "w:tblStyleColBandSize",
    "w:tblW",
    "w:jc",
    "w:tblCellSpacing",
    "w:tblInd",
    "w:tblBorders",
    "w:shd",
    "w:tblLayout",
    "w:tblCellMar",
    "w:tblLook",
    "w:tblCaption",
    "w:tblDescription",
)

SECTPR_AFTER_BIDI = ("w:rtlGutter", "w:docGrid", "w:printerSettings", "w:sectPrChange")


def set_paragraph_bidi(paragraph) -> None:
    """Mark a paragraph as right-to-left."""
    pPr = paragraph._p.get_or_add_pPr()
    if pPr.find(qn("w:bidi")) is not None:
        return
    bidi = OxmlElement("w:bidi")
    bidi.set(qn("w:val"), "1")
    pPr.insert_element_before(bidi, *PPR_AFTER_BIDI)


def set_run_rtl(run) -> None:
    """Mark a run as right-to-left and give it the Arabic complex-script font."""
    rPr = run._r.get_or_add_rPr()
    if rPr.find(qn("w:rtl")) is None:
        rtl = OxmlElement("w:rtl")
        rtl.set(qn("w:val"), "1")
        rPr.insert_element_before(rtl, *RPR_AFTER_RTL)
    fonts = rPr.get_or_add_rFonts()
    fonts.set(qn("w:cs"), ARABIC_FONT)
    fonts.set(qn("w:ascii"), LATIN_FONT)
    fonts.set(qn("w:hAnsi"), LATIN_FONT)


def set_table_rtl(table) -> None:
    """Lay a table out right-to-left."""
    tblPr = table._tbl.tblPr
    if tblPr.find(qn("w:bidiVisual")) is not None:
        return
    bidi = OxmlElement("w:bidiVisual")
    tblPr.insert_element_before(bidi, *TBLPR_AFTER_BIDI_VISUAL)


def set_section_bidi(document) -> None:
    """Make the page flow right-to-left."""
    sectPr = document.sections[0]._sectPr
    if sectPr.find(qn("w:bidi")) is not None:
        return
    bidi = OxmlElement("w:bidi")
    bidi.set(qn("w:val"), "1")
    sectPr.insert_element_before(bidi, *SECTPR_AFTER_BIDI)


def add_paragraph(document, text: str, size: float, bold: bool, gray: bool, rtl: bool):
    """Add a styled paragraph, right-aligned and bidi when the locale is Arabic."""
    paragraph = document.add_paragraph()
    run = paragraph.add_run(text)
    run.bold = bold
    run.font.size = Pt(size)
    run.font.name = LATIN_FONT
    if gray:
        run.font.color.rgb = RGBColor(0x4B, 0x55, 0x63)
    if rtl:
        set_paragraph_bidi(paragraph)
        set_run_rtl(run)
        # No explicit alignment: Word and LibreOffice both align a bidi
        # paragraph to the right, and an explicit `jc=right` flips to the left
        # in some readers.
    return paragraph


def build_template(locale: Locale) -> bytes:
    """Build the .docx skeleton for one locale and return its bytes."""
    rtl = locale == Locale.AR
    document = Document()
    if rtl:
        set_section_bidi(document)

    normal = document.styles["Normal"]
    normal.font.name = LATIN_FONT
    normal.font.size = Pt(10.5)
    normal.element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:cs"), ARABIC_FONT)

    add_paragraph(document, "{{ title }}", 19, True, False, rtl)
    add_paragraph(document, "{{ meta }}", 9.5, False, True, rtl)
    add_paragraph(document, "{{ business_name }}", 12, True, False, rtl)

    headline = document.add_table(rows=4, cols=2)
    headline.style = "Table Grid"
    if rtl:
        set_table_rtl(headline)
    headline.cell(0, 0).text = HEADERS[locale][0]
    headline.cell(0, 1).text = HEADERS[locale][1]
    headline.cell(1, 0).text = "{%tr for row in headline_rows %}"
    headline.cell(2, 0).text = "{{ row[0] }}"
    headline.cell(2, 1).text = "{{ row[1] }}"
    headline.cell(3, 0).text = "{%tr endfor %}"
    for row in headline.rows:
        for cell in row.cells:
            for paragraph in cell.paragraphs:
                if rtl:
                    set_paragraph_bidi(paragraph)
                for run in paragraph.runs:
                    if rtl:
                        set_run_rtl(run)

    add_paragraph(document, TABLES_ANCHOR, 9, False, True, rtl)

    document.add_paragraph("{%p for para in paragraphs %}")
    add_paragraph(document, "{{ para[0] }}", 12.5, True, False, rtl)
    add_paragraph(document, "{{ para[1] }}", 10.5, False, False, rtl)
    document.add_paragraph("{%p endfor %}")

    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()
