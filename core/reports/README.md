# core/reports
**Owners:** عمر حسين (+ محمد طاهر ومحمود عمرو) · **Version:** 1.0.0 · **Status:** built, tested, not merged

A bilingual report builder: `ReportPayload` → `ReportDocument` → PDF (Playwright) and Word
(docxtpl), in Arabic and English, with every number carrying its own value, date, source and
version.

```python
from core.reports import build_document, export_document

document = build_document(payload, summary=bilingual_summary, country_code="EG")
files = export_document(document).files   # pdf_en, pdf_ar, docx_en, docx_ar
```

Run the tests: `pytest tests/test_reports_*.py -q` (63 tests). The sample document is built
through `core/engine`, Amr's other module, so the two packages are reviewed together. Rendering needs Chromium
(`playwright install chromium`) and `pdftotext` (poppler); without them the export tests skip.

## Files

| File | What it holds |
|---|---|
| `payload.py` | `ReportNumber`, `ReportTable`, `ReportParagraph`, `ReportDocument` and the rejection rules |
| `numbers.py` | the one formatting rule, numeric-token scanning, bidi isolation |
| `localization.py` | report titles, country names (EG → مصر / Egypt), currency names |
| `document.py` | builds a `ReportDocument` from the orchestrator's `ReportPayload` and the engine result |
| `html.py` | HTML rendering (also usable as a preview) |
| `pdf.py` | Playwright → PDF bytes |
| `templates.py` | the Word skeleton per locale, with the right-to-left settings |
| `docx.py` | docxtpl fill plus the tables, → `.docx` bytes |
| `export.py` | all four outputs in one call |
| `verify.py` | reads the numbers back out of each rendered file and compares them |

## Rules this module enforces

1. **No number without provenance.** A `ReportNumber` requires `value`, `as_of`, `source` and
   `version`. Missing any of them is a validation error, so an unsourced figure cannot be built.
2. **No unsourced numbers in prose.** Every numeric token in a label, table title, paragraph or
   business name must be the exact formatted string of a registered number. Anything else raises
   `UnsourcedNumberError` with the offending tokens. `allowed_literals` is the only escape, for
   things like "Step 1".
3. **No dead numbers.** A registered number must appear in the headline or a table; a number that
   nothing shows is rejected.
4. **One formatting rule.** Money `4,000.00 EGP`, percentages `36.0%`, multiples `20.0x`, counts
   `47.06`. Western digits and Latin currency codes in both languages, so the four outputs carry
   identical strings.
5. **Bidi is explicit.** In HTML each number sits in a `.num` span with `unicode-bidi: isolate`;
   in Word each number is wrapped in LRI/PDI and the page, paragraphs, runs and tables are marked
   right-to-left for Arabic. The date in the meta line is isolated too, so it cannot reverse.
6. **Same numbers in all four files.** `verify.assert_same_numbers` reads each rendered output
   (pdftotext for PDF, python-docx for Word) and fails if any number is missing or any number
   appears that the document does not hold.

## Decisions taken here (Amr to confirm)

- **D-1 Percentages are ratios.** A percentage fact is stored in [0, 1] (the contract's rule for
  every ratio) and printed ×100 with one decimal: `0.36` → `36.0%`.
- **D-2 ROAS prints one decimal.** `20` → `20.0x`. A break-even ROAS of 2.9412 therefore prints
  `2.9x`; if you want two decimals for multiples, it is one constant in `numbers.py`.
- **D-3 Numbers stay Western and Latin in Arabic.** No Arabic-Indic digits and no ج.م inside a
  number, so the Arabic and English files cannot drift apart.
- **D-4 Dates print ISO** (`2026-12-16`) in both languages, isolated. A localised month name
  would need a second month table and would read differently in each file.
- **D-5 Country is an argument.** `BusinessProfileSnapshot` has no country field, so
  `build_document` takes `country_code`. When the profile carries it, this argument goes away.
- **D-6 The bilingual summary is supplied by the caller.** `ReportPayload.executive_summary` is a
  single string, so the report never uses it for both languages; a `BilingualText` there would be
  a contract proposal for Youssef, not a change this module makes.
- **D-7 Word tables are appended with python-docx.** docxtpl fills the cover, the meta line, the
  headline table and the prose; the body tables are inserted at the template's anchor, because
  Word cannot nest Jinja row loops across a variable number of tables.
- **D-8 Word alignment comes from the bidi flag only.** An explicit `jc=right` on a bidi
  paragraph flips to the left in LibreOffice, so the template sets no alignment for Arabic.
- **D-9 Fallback provenance.** If the payload's financial result is the plain contract model
  rather than the engine's `EngineResult`, engine numbers fall back to
  `core.engine:<name>@<version>` and version 1. That keeps the report renderable without the
  engine's subclass, but the real source refs come from the engine's `sources` map.

## Open questions for Amr (not decided in code)

- **Where verification runs relative to compute.** This module renders whatever
  `ReportPayload.financial_result` and the facts say. It does not call `core/trust`, and it makes
  no assumption about whether Amir's verifier ran before compute or after it. Two placements are
  possible: verification inside the compute stage, so a payload only reaches reports already
  checked, or verification at the report stage, so reports asks `core/trust` to check the payload
  and refuses to render a failed one. The per-number provenance this module already carries is
  what the verifier needs either way; which stage owns the check is a team decision.
- **Should a payload whose `trust_report.passed` is False be refused?** Not implemented; it would
  be a one-line gate in `build_document`.
- **Charts.** The tech doc asks for 300 DPI charts in the report; this package has none yet.

## Deliberately not in this package

- `core/trust` calls, verification placement (above), and any change to a shared contract.
- Report storage, signed links and the export endpoints (Nasr, `apps/api`).
- Page numbers and headers/footers in the PDF; the report id is printed as a footer instead.
- `core/research` connectors and multi-currency (separate deliveries; multi-currency needs an FX
  rate source and a date).

## Tests

| File | Covers |
|---|---|
| `test_reports_numbers.py` | 36.0%, 20.0x, money grouping, rounding, Western digits, token scanning, isolation |
| `test_reports_payload.py` | every rejection rule: missing value/date/source/version, blank source, currency rules, duplicate keys, unregistered references, dead numbers, unsourced prose, Arabic-Indic digits, allowed literals |
| `test_reports_localization.py` | مصر / Egypt, unknown codes, currency names, titles |
| `test_reports_document.py` | building from the real payload, provenance per number, orphan numbers, refusing a payload without a compute result, refusing an unsourced summary |
| `test_reports_export.py` | the four files, identical numbers across them, a missing number caught, an extra number caught, Egypt in Arabic, RTL Word, isolated numbers, both titles, the report id |
