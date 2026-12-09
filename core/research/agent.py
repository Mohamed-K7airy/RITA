"""Background Researcher Agent (`core/research/agent.py` — Owner: جشوا).

Implements `ResearcherProtocol` from `core/contracts/protocols.py`:
  - Runs STRICTLY as a background job (never blocks interactive chat).
  - Enforces 3 to 5 unique sources per `ResearchBundle`, each with URL + date.
  - Enforces hard `token_budget` ceiling and caches per `(niche, market)`.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from pydantic import ValidationError

from core.contracts.common import ProvenanceType
from core.contracts.research import ResearchBundle, ResearchFinding, ResearchRequest
from core.research.cache import NicheResearchCache
from core.research.tools import (
    FindingExtractorProtocol,
    PageReaderToolProtocol,
    WebSearchToolProtocol,
)

#: Rough characters-per-token ratio used to pre-charge a page read against the budget.
CHARS_PER_TOKEN = 4

#: Upper bound handed to the reader tool for a single page (matches its own default).
MAX_CHARS_PER_PAGE = 12000

#: A page shorter than this cannot carry a usable finding, so the loop stops instead of reading it.
MIN_READ_CHARS = 400

#: How long a produced `ResearchBundle` stays fresh for the niche cache.
BUNDLE_TTL = timedelta(days=3)


class ResearcherToolingError(RuntimeError):
    """Raised when a required tool protocol was never injected into the agent."""


class InsufficientSourcesError(RuntimeError):
    """Raised when research cannot reach `request.min_sources` dated, URL-backed sources."""


@dataclass(frozen=True, slots=True)
class _Candidate:
    """A deduplicated search hit waiting to be read."""

    url: str
    title: str


def _estimate_tokens(text: str) -> int:
    """Estimate the tokens a page read costs, using the 4-characters-per-token heuristic."""
    return max(1, len(text) // CHARS_PER_TOKEN)


def _validated_finding(finding: object, *, fallback_title: str) -> ResearchFinding | None:
    """Rebuild one extractor finding through the contract, or drop it if it is unusable.

    Findings without a real `source_url` or `source_date` (and anything else the contract
    rejects) are dropped here, so a sloppy extractor can never leak an unsourced claim
    into the bundle.
    """
    source_url = getattr(finding, "source_url", None)
    source_date = getattr(finding, "source_date", None)
    claim = getattr(finding, "claim", None)

    if not isinstance(source_url, str) or not source_url.startswith(("http://", "https://")):
        return None
    if not isinstance(source_date, date):
        return None
    if not isinstance(claim, str) or not claim.strip():
        return None

    source_title = getattr(finding, "source_title", None)
    try:
        return ResearchFinding(
            claim=claim.strip(),
            value=getattr(finding, "value", None),
            unit=getattr(finding, "unit", None),
            source_url=source_url,
            source_title=(
                source_title.strip()
                if isinstance(source_title, str) and source_title.strip()
                else fallback_title
            ),
            source_date=source_date,
            provenance_type=getattr(finding, "provenance_type", ProvenanceType.SOURCED),
        )
    except ValidationError:
        return None


class BackgroundResearcherAgent:
    """Production Researcher Agent implementing `ResearcherProtocol`.

    The loop is deliberately small: search once per topic, then read and extract pages in
    search order until `max_sources` dated sources are cited or the token budget runs out.
    Interactive chat only ever calls `get_cached_bundle`; the expensive loop lives in
    `run_background_research`, which is async and awaits tool I/O only.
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

    def schedule_background_research(
        self,
        request: ResearchRequest,
    ) -> asyncio.Task[ResearchBundle]:
        """Hand the job to the running event loop and return immediately.

        This is the only way chat should start research: the caller keeps its turn, and a
        cron worker or this task refreshes the niche cache out of band.
        """
        return asyncio.create_task(
            self.run_background_research(request),
            name=f"rita-research-{request.niche}-{request.market}",
        )

    async def run_background_research(
        self,
        request: ResearchRequest,
    ) -> ResearchBundle:
        search_tool, reader_tool, extractor_tool = self._require_tools()

        cached = self.cache.get(niche=request.niche, market=request.market)
        if cached is not None:
            # A fresh bundle for this (niche, market) is reused: a refresh never re-spends budget.
            return cached

        candidates = await self._collect_candidates(request, search_tool=search_tool)
        findings, tokens_used = await self._read_and_extract(
            request,
            candidates,
            reader_tool=reader_tool,
            extractor_tool=extractor_tool,
        )

        cited_urls = {finding.source_url for finding in findings}
        if len(cited_urls) < request.min_sources:
            raise InsufficientSourcesError(
                f"Research for niche '{request.niche}' ({request.market}) cited "
                f"{len(cited_urls)} usable source(s) but min_sources is {request.min_sources}. "
                f"Scanned {len(candidates)} candidate URL(s) and spent {tokens_used} of "
                f"{request.token_budget} tokens."
            )

        generated_at = datetime.now(UTC)
        bundle = ResearchBundle(
            niche=request.niche,
            market=request.market,
            generated_at=generated_at,
            expires_at=generated_at + BUNDLE_TTL,
            findings=findings,
            sources_used=len(cited_urls),
            tokens_used=tokens_used,
            token_budget=request.token_budget,
        )
        self.cache.put(bundle)
        return bundle

    def _require_tools(
        self,
    ) -> tuple[WebSearchToolProtocol, PageReaderToolProtocol, FindingExtractorProtocol]:
        """Return the injected tool trio, or name the protocols the agent is missing."""
        search_tool = self.search_tool
        reader_tool = self.reader_tool
        extractor_tool = self.extractor_tool
        if search_tool is None or reader_tool is None or extractor_tool is None:
            missing = [
                name
                for name, tool in (
                    ("search_tool", search_tool),
                    ("reader_tool", reader_tool),
                    ("extractor_tool", extractor_tool),
                )
                if tool is None
            ]
            raise ResearcherToolingError(
                "BackgroundResearcherAgent cannot run background research without "
                f"{', '.join(missing)}. Inject WebSearchToolProtocol, PageReaderToolProtocol "
                "and FindingExtractorProtocol before scheduling the job."
            )
        return search_tool, reader_tool, extractor_tool

    @staticmethod
    def _build_query(topic: str, request: ResearchRequest) -> str:
        """Scope one topic to the niche and market being researched."""
        return f"{topic}: {request.niche} market ({request.market})"

    async def _collect_candidates(
        self,
        request: ResearchRequest,
        *,
        search_tool: WebSearchToolProtocol,
    ) -> list[_Candidate]:
        """Search every topic and return http(s) hits, unique by URL, in search order."""
        candidates: list[_Candidate] = []
        seen_urls: set[str] = set()

        for topic in request.query_topics:
            results = await search_tool.search(
                self._build_query(topic, request),
                max_results=request.max_sources,
            )
            for result in results:
                url = (result.get("url") or "").strip()
                if not url.startswith(("http://", "https://")) or url in seen_urls:
                    continue
                seen_urls.add(url)
                title = (result.get("title") or "").strip() or url
                candidates.append(_Candidate(url=url, title=title))

        return candidates

    async def _read_and_extract(
        self,
        request: ResearchRequest,
        candidates: list[_Candidate],
        *,
        reader_tool: PageReaderToolProtocol,
        extractor_tool: FindingExtractorProtocol,
    ) -> tuple[list[ResearchFinding], int]:
        """Read and extract page by page, stopping at `max_sources` or at the budget ceiling."""
        findings: list[ResearchFinding] = []
        cited_urls: set[str] = set()
        tokens_used = 0

        for candidate in candidates:
            if len(cited_urls) >= request.max_sources:
                break

            remaining = request.token_budget - tokens_used
            # Half of what is left pays for the read, the other half is reserved for extraction.
            max_chars = min(MAX_CHARS_PER_PAGE, (remaining // 2) * CHARS_PER_TOKEN)
            if max_chars < MIN_READ_CHARS:
                break

            content = await reader_tool.read_url(candidate.url, max_chars=max_chars)
            if not content.strip():
                continue

            page_findings, extract_tokens = await extractor_tool.extract(
                url=candidate.url,
                title=candidate.title,
                content=content,
                topics=request.query_topics,
            )

            page_tokens = _estimate_tokens(content) + extract_tokens
            if tokens_used + page_tokens > request.token_budget:
                # The page cost more than the reserve: drop it and stop inside the ceiling.
                break
            tokens_used += page_tokens

            for finding in page_findings:
                usable = _validated_finding(finding, fallback_title=candidate.title)
                if usable is None:
                    continue
                if usable.source_url not in cited_urls and len(cited_urls) >= request.max_sources:
                    continue
                findings.append(usable)
                cited_urls.add(usable.source_url)

        return findings, tokens_used
