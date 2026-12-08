"""Typed Tool Protocols for the Background Researcher Agent (`core/research/tools.py`).

Owner: جشوا.
"""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from core.contracts.research import ResearchFinding


@runtime_checkable
class WebSearchToolProtocol(Protocol):
    """Returns candidate URLs + titles for a research query."""

    async def search(self, query: str, *, max_results: int = 5) -> list[dict[str, str]]: ...


@runtime_checkable
class PageReaderToolProtocol(Protocol):
    """Fetches and extracts clean text from a single URL within token bounds."""

    async def read_url(self, url: str, *, max_chars: int = 12000) -> str: ...


@runtime_checkable
class FindingExtractorProtocol(Protocol):
    """Extracts dated, URL-backed `ResearchFinding` items from page text."""

    async def extract(
        self,
        *,
        url: str,
        title: str,
        content: str,
        topics: list[str],
    ) -> tuple[list[ResearchFinding], int]:
        """Return `(findings, tokens_used)`."""
        ...
