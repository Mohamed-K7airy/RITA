"""HTML rendering of a report document.

The PDF path renders this HTML with Chromium. Every number sits in a `.num`
span that isolates it from the surrounding bidi text, so a value keeps its
direction inside an Arabic sentence and reads the same in both languages.
"""

from __future__ import annotations

import html as html_lib

from core.contracts.common import Locale
from core.reports.localization import REPORT_TITLES, country_name, currency_name
from core.reports.numbers import isolate, isolate_numbers
from core.reports.payload import ReportDocument

CSS = """
@page { size: A4; margin: 18mm 16mm 16mm 16mm; }
body { font-family: 'Noto Sans', 'Noto Naskh Arabic', sans-serif; font-size: 10.5pt;
       color: #111827; line-height: 1.55; margin: 0; }
h1 { font-size: 19pt; margin: 0 0 4px 0; }
h2 { font-size: 12.5pt; margin: 16px 0 6px 0; padding-bottom: 3px;
     border-bottom: 1px solid #d1d5db; }
.meta { color: #4b5563; font-size: 9.5pt; margin: 0 0 14px 0; }
.headline { display: flex; gap: 8px; margin: 10px 0 6px 0; }
.card { flex: 1; border: 1px solid #d1d5db; border-radius: 4px; padding: 7px 9px; }
.card .label { font-size: 8.5pt; color: #4b5563; display: block; }
.card .value { font-size: 12.5pt; font-weight: 600; }
table { width: 100%; border-collapse: collapse; margin: 6px 0 10px 0; }
th, td { border: 1px solid #d1d5db; padding: 5px 7px; text-align: start; vertical-align: top; }
th { background: #f3f4f6; font-weight: 600; }
.num { direction: ltr; unicode-bidi: isolate; white-space: nowrap;
       font-variant-numeric: tabular-nums; }
p { margin: 0 0 8px 0; }
.foot { margin-top: 14px; color: #6b7280; font-size: 8.5pt; }
body.rtl { direction: rtl; }
"""


def _esc(text: str) -> str:
    return html_lib.escape(text)


def _num(value: str) -> str:
    return f"<span class='num'>{_esc(value)}</span>"


def meta_parts(document: ReportDocument, locale: Locale) -> list[str]:
    """Business, country and currency, in the requested language."""
    parts = [document.business_name.for_locale(locale)]
    if document.country_code:
        parts.append(country_name(document.country_code, locale))
    parts.append(currency_name(document.currency, locale))
    return parts


def meta_line(document: ReportDocument, locale: Locale) -> str:
    """The meta line as plain text, with the date isolated so RTL text cannot reorder it."""
    date = document.generated_at.date().isoformat()
    return " · ".join(meta_parts(document, locale) + [isolate(date)])


def render_html(document: ReportDocument, locale: Locale) -> str:
    """Render one locale of the report as a standalone HTML document."""
    is_rtl = locale == Locale.AR
    title = REPORT_TITLES[locale]
    out: list[str] = [
        "<!DOCTYPE html>",
        f"<html lang='{'ar' if is_rtl else 'en'}' dir='{'rtl' if is_rtl else 'ltr'}'>",
        "<head><meta charset='utf-8'>",
        f"<title>{_esc(title)}</title>",
        f"<style>{CSS}</style></head>",
        f"<body class='{'rtl' if is_rtl else 'ltr'}'>",
        f"<h1>{_esc(title)}</h1>",
        "<div class='meta'>"
        + " · ".join([_esc(part) for part in meta_parts(document, locale)])
        + " · <span class='num'>"
        + _esc(document.generated_at.date().isoformat())
        + "</span></div>",
        "<div class='headline'>",
    ]
    for label, value in document.headline(locale):
        out.append(
            f"<div class='card'><span class='label'>{_esc(label)}</span>"
            f"<span class='value'>{_num(value)}</span></div>"
        )
    out.append("</div>")

    for table in document.tables:
        out.append(f"<h2>{_esc(table.title.for_locale(locale))}</h2>")
        out.append("<table><thead><tr>")
        for column in table.columns:
            out.append(f"<th>{_esc(column.for_locale(locale))}</th>")
        out.append("</tr></thead><tbody>")
        for row in document.table_rows(table, locale):
            out.append("<tr>")
            out.append(f"<td>{_esc(row[0])}</td>")
            for cell in row[1:]:
                out.append(f"<td>{_num(cell)}</td>")
            out.append("</tr>")
        out.append("</tbody></table>")

    for paragraph in document.paragraphs:
        out.append(f"<h2>{_esc(paragraph.heading.for_locale(locale))}</h2>")
        out.append(f"<p>{_esc(isolate_numbers(paragraph.body.for_locale(locale)))}</p>")

    appendix_title = "Sources" if locale == Locale.EN else "المصادر"
    headers = (
        ["Number", "As of", "Source", "Version"]
        if locale == Locale.EN
        else ["الرقم", "بتاريخ", "المصدر", "الإصدار"]
    )
    out.append(f"<h2>{_esc(appendix_title)}</h2><table><thead><tr>")
    for header in headers:
        out.append(f"<th>{_esc(header)}</th>")
    out.append("</tr></thead><tbody>")
    for label, as_of, source, version in document.source_rows(locale):
        out.append(
            f"<tr><td>{_esc(label)}</td><td>{_num(as_of)}</td>"
            f"<td>{_esc(source)}</td><td>{_num(version)}</td></tr>"
        )
    out.append("</tbody></table>")
    out.append(f"<div class='foot'>{_esc(document.report_id)}</div>")
    out.append("</body></html>")
    return "\n".join(out)
