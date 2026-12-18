"""Check that the rendered outputs carry exactly the numbers the document holds."""

from __future__ import annotations

import pathlib
import shutil
import subprocess
import tempfile

from core.contracts.common import Locale
from core.reports.numbers import number_tokens, strip_bidi
from core.reports.payload import ReportDocument


class PdfTextUnavailable(RuntimeError):
    """Raised when no PDF text extractor is installed."""


def pdf_text(pdf_bytes: bytes) -> str:
    """Extract the text of a PDF with poppler's pdftotext."""
    if shutil.which("pdftotext") is None:
        raise PdfTextUnavailable("pdftotext (poppler) is needed to check a rendered PDF")
    with tempfile.TemporaryDirectory() as directory:
        path = pathlib.Path(directory) / "report.pdf"
        path.write_bytes(pdf_bytes)
        completed = subprocess.run(
            ["pdftotext", "-q", str(path), "-"],
            capture_output=True,
            check=True,
        )
    return completed.stdout.decode("utf-8", "replace")


def tokens(text: str) -> set[str]:
    """Numeric tokens in a rendered text, with bidi controls and Arabic digits normalised."""
    return set(number_tokens(strip_bidi(text)))


def expected_tokens(document: ReportDocument) -> set[str]:
    """Every numeric token a faithful rendering of this document must contain."""
    expected: set[str] = set()
    for number in document.numbers:
        expected.update(tokens(number.formatted()))
    for _label, as_of, source, version in document.source_rows(Locale.EN):
        expected.update(tokens(as_of))
        expected.update(tokens(version))
        expected.update(tokens(source))
    expected.update(tokens(document.generated_at.date().isoformat()))
    expected.update(tokens(document.report_id))
    for literal in document.allowed_literals:
        expected.update(tokens(literal))
    return expected


def check_outputs(document: ReportDocument, texts: dict[str, str]) -> list[str]:
    """Compare each output's numbers with the document. Returns a list of problems."""
    expected = expected_tokens(document)
    problems: list[str] = []
    for name, text in texts.items():
        present = tokens(text)
        missing = sorted(expected - present)
        extra = sorted(present - expected)
        if missing:
            problems.append(f"{name}: missing numbers {missing}")
        if extra:
            problems.append(f"{name}: numbers with no source {extra}")
    return problems


def assert_same_numbers(document: ReportDocument, texts: dict[str, str]) -> None:
    """Raise AssertionError when any output disagrees with the document's numbers."""
    problems = check_outputs(document, texts)
    if problems:
        raise AssertionError("; ".join(problems))
