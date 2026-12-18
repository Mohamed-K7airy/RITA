"""Export a report document to PDF and Word, in both languages."""

from __future__ import annotations

import pathlib
from dataclasses import dataclass

from core.contracts.common import Locale
from core.reports.docx import render_docx
from core.reports.html import render_html
from core.reports.payload import ReportDocument
from core.reports.pdf import render_pdf

LOCALES: tuple[Locale, ...] = (Locale.EN, Locale.AR)
EXTENSIONS = {"pdf": "pdf", "docx": "docx"}


@dataclass(frozen=True)
class ExportedReport:
    """The four rendered files, keyed `pdf_en`, `pdf_ar`, `docx_en`, `docx_ar`."""

    files: dict[str, bytes]

    def keys(self) -> list[str]:
        return sorted(self.files)


def export_document(document: ReportDocument) -> ExportedReport:
    """Render the document to PDF and Word in English and Arabic."""
    files: dict[str, bytes] = {}
    for locale in LOCALES:
        files[f"pdf_{locale.value}"] = render_pdf(render_html(document, locale))
        files[f"docx_{locale.value}"] = render_docx(document, locale)
    return ExportedReport(files=files)


def export_to_dir(
    document: ReportDocument, directory: str | pathlib.Path
) -> dict[str, pathlib.Path]:
    """Write the four files into a directory and return their paths."""
    target = pathlib.Path(directory)
    target.mkdir(parents=True, exist_ok=True)
    written: dict[str, pathlib.Path] = {}
    for name, blob in export_document(document).files.items():
        extension, locale = name.split("_")
        path = target / f"{document.report_id}_{locale}.{extension}"
        path.write_bytes(blob)
        written[name] = path
    return written
