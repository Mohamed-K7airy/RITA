"""The four rendered outputs: PDF and Word, English and Arabic.

These tests render real files, so they need Chromium (`playwright install
chromium`) and poppler's `pdftotext`; without them they skip with a message
instead of failing.
"""

import pytest
from report_samples import demo_document

from core.reports import check_outputs, export_document
from core.reports.docx import docx_is_rtl, read_docx_text
from core.reports.pdf import PdfRendererUnavailable
from core.reports.pdf import is_available as pdf_is_available
from core.reports.verify import PdfTextUnavailable, pdf_text

requires_browser = pytest.mark.skipif(
    not pdf_is_available(), reason="Playwright's Chromium is not installed"
)


@pytest.fixture(scope="module")
def exported():
    document = demo_document()
    try:
        return document, export_document(document)
    except PdfRendererUnavailable as error:  # pragma: no cover - depends on the machine
        pytest.skip(str(error))


@pytest.fixture(scope="module")
def texts(exported):
    _, bundle = exported
    try:
        return {
            "pdf_en": pdf_text(bundle.files["pdf_en"]),
            "pdf_ar": pdf_text(bundle.files["pdf_ar"]),
            "docx_en": read_docx_text(bundle.files["docx_en"]),
            "docx_ar": read_docx_text(bundle.files["docx_ar"]),
        }
    except PdfTextUnavailable as error:  # pragma: no cover - depends on the machine
        pytest.skip(str(error))


@requires_browser
def test_four_files_are_produced(exported) -> None:
    _, bundle = exported
    assert bundle.keys() == ["docx_ar", "docx_en", "pdf_ar", "pdf_en"]
    assert bundle.files["pdf_en"].startswith(b"%PDF")
    assert bundle.files["pdf_ar"].startswith(b"%PDF")
    assert bundle.files["docx_en"].startswith(b"PK")
    assert bundle.files["docx_ar"].startswith(b"PK")


@requires_browser
def test_the_numbers_are_identical_in_all_four_outputs(exported, texts) -> None:
    document, _ = exported
    assert check_outputs(document, texts) == []


@requires_browser
def test_a_missing_number_is_caught(exported, texts) -> None:
    document, _ = exported
    truncated = dict(texts)
    truncated["docx_ar"] = truncated["docx_ar"].replace("4,000.00", "")
    problems = check_outputs(document, truncated)
    assert any("4,000.00" in problem for problem in problems)


@requires_browser
def test_an_extra_number_is_caught(exported, texts) -> None:
    document, _ = exported
    tampered = dict(texts)
    tampered["pdf_en"] = tampered["pdf_en"] + "\nprofit 7,777.00 EGP"
    problems = check_outputs(document, tampered)
    assert any("7,777.00" in problem for problem in problems)


@requires_browser
def test_arabic_outputs_name_egypt_in_arabic(exported, texts) -> None:
    _, bundle = exported
    assert "مصر" in texts["pdf_ar"]
    assert "مصر" in texts["docx_ar"]
    assert "Egypt" in texts["pdf_en"]
    assert "Egypt" in texts["docx_en"]


@requires_browser
def test_arabic_word_document_is_right_to_left(exported) -> None:
    _, bundle = exported
    assert docx_is_rtl(bundle.files["docx_ar"]) is True
    assert docx_is_rtl(bundle.files["docx_en"]) is False


@requires_browser
def test_numbers_are_isolated_in_the_arabic_word_document(exported) -> None:
    _, bundle = exported
    assert "\u2066" in read_docx_text(bundle.files["docx_ar"])


@requires_browser
def test_each_language_carries_its_own_title(exported, texts) -> None:
    _, bundle = exported
    assert "تقرير قرارات الأعمال" in texts["pdf_ar"]
    assert "Business Decision Report" in texts["pdf_en"]


@requires_browser
def test_percentages_and_roas_print_as_agreed(exported, texts) -> None:
    for name in ("pdf_en", "pdf_ar", "docx_en", "docx_ar"):
        assert "36.0%" not in texts[name]
        assert "60.0%" in texts[name]
        assert "2.9x" in texts[name]


@requires_browser
def test_the_report_id_is_printed_in_every_output(exported, texts) -> None:
    document, _ = exported
    for text in texts.values():
        assert document.report_id in text
