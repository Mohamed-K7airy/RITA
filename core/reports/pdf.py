"""PDF rendering through Playwright.

Chromium lays out the HTML from `core/reports/html.py` and prints it to A4. The
browser is a system dependency: `playwright install chromium` once per machine.
"""

from __future__ import annotations

from pathlib import Path


class PdfRendererUnavailable(RuntimeError):
    """Raised when Chromium cannot be started."""


def is_available() -> bool:
    """True when Playwright can find a Chromium build."""
    try:
        from playwright.sync_api import sync_playwright

        with sync_playwright() as playwright:
            exe = playwright.chromium.executable_path
            return bool(exe) and Path(exe).is_file()
    except Exception:
        return False


def render_pdf(html: str) -> bytes:
    """Render one HTML report to PDF bytes."""
    try:
        from playwright.sync_api import Error as PlaywrightError
        from playwright.sync_api import sync_playwright
    except ImportError as error:  # pragma: no cover - dependency is in pyproject
        raise PdfRendererUnavailable("playwright is not installed") from error

    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch()
            try:
                page = browser.new_page()
                page.set_content(html, wait_until="load")
                return page.pdf(format="A4", print_background=True)
            finally:
                browser.close()
    except PlaywrightError as error:
        raise PdfRendererUnavailable(
            "Playwright could not start Chromium; run `playwright install chromium`"
        ) from error
