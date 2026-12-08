"""Rita Background Researcher Agent (`core/research` — Owner: جشوا)."""

from core.research.agent import BackgroundResearcherAgent
from core.research.cache import NicheResearchCache
from core.research.tools import (
    FindingExtractorProtocol,
    PageReaderToolProtocol,
    WebSearchToolProtocol,
)

__all__ = [
    "BackgroundResearcherAgent",
    "FindingExtractorProtocol",
    "NicheResearchCache",
    "PageReaderToolProtocol",
    "WebSearchToolProtocol",
]
