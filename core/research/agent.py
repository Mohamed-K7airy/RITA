"""Background Researcher Agent (`core/research/agent.py` — Owner: جشوا).

Implements `ResearcherProtocol` from `core/contracts/protocols.py`:
  - Runs STRICTLY as a background job (never blocks interactive chat).
  - Enforces 3 to 5 unique sources per `ResearchBundle`, each with URL + date.
  - Enforces hard `token_budget` ceiling and caches per `(niche, market)`.
"""

from __future__ import annotations

from core.contracts.research import ResearchBundle, ResearchRequest
from core.research.cache import NicheResearchCache
from core.research.tools import (
    FindingExtractorProtocol,
    PageReaderToolProtocol,
    WebSearchToolProtocol,
)


class BackgroundResearcherAgent:
    """Production Researcher Agent implementing `ResearcherProtocol`.

    TODO (جشوا):
        1. Implement search + read + extract loop using the 3 typed tool protocols
           (`search_tool`, `reader_tool`, `extractor_tool`).
        2. Enforce source count in `[request.min_sources, request.max_sources]` (3..5)
           and stop reading before `tokens_used` exceeds `request.token_budget`.
        3. Validate every finding has a real `source_url` + `source_date`, build
           `ResearchBundle`, store it in `self.cache.put(bundle)`, and return it.
        4. Trigger via background task / cron worker — NEVER synchronously in chat.
    """

    def __init__(
        self,
        *,
        cache: NicheResearchCache | None = None,
        search_tool: WebSearchToolProtocol | None = None,
        reader_tool: PageReaderToolProtocol | None = None,
        extractor_tool: FindingExtractorProtocol | None = None,
    ) -> None:
        self.cache = cache or NicheResearchCache()
        self.search_tool = search_tool
        self.reader_tool = reader_tool
        self.extractor_tool = extractor_tool

    def get_cached_bundle(
        self,
        *,
        niche: str,
        market: str = "EG",
    ) -> ResearchBundle | None:
        """Non-blocking O(1) cache read invoked by `core/orchestrator` in the `plan` stage."""
        return self.cache.get(niche=niche, market=market)

    async def run_background_research(
        self,
        request: ResearchRequest,
    ) -> ResearchBundle:
        _ = request
        raise NotImplementedError(
            "TODO (جشوا): implement background search->read->extract loop respecting "
            "3-5 sources, token_budget cap, dated URLs, and NicheResearchCache."
        )
