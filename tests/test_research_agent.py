"""Tests for the Background Researcher Agent (`core/research/agent.py` — Owner: جشوا).

Every tool is a fake that satisfies the runtime-checkable protocols in
`core/research/tools.py`, so the suite never touches the network: the fakes seed the
candidate URLs, the page text, the findings and the token counts that the
search -> read -> extract loop has to police.
"""

from __future__ import annotations

import asyncio
from datetime import date

import pytest

from core.contracts.common import FactUnit
from core.contracts.protocols import ResearcherProtocol
from core.contracts.research import ResearchBundle, ResearchFinding, ResearchRequest
from core.research.agent import (
    BackgroundResearcherAgent,
    InsufficientSourcesError,
    ResearcherToolingError,
)
from core.research.cache import NicheResearchCache
from core.research.tools import (
    FindingExtractorProtocol,
    PageReaderToolProtocol,
    WebSearchToolProtocol,
)

SOURCE_DATE = date(2026, 11, 1)
URLS = [f"https://example.com/market-{index}" for index in range(1, 9)]

# One page of `page_chars` characters costs `page_chars // 4` tokens, so a default page is
# 100 tokens and one extraction 200 tokens: 300 tokens per cited source.
PAGE_CHARS = 400
TOKENS_PER_EXTRACT = 200


class FakeSearchTool:
    """Deterministic search stub returning pre-seeded hits for every query."""

    def __init__(self, urls: list[str]) -> None:
        self.urls = list(urls)
        self.calls: list[tuple[str, int]] = []

    async def search(self, query: str, *, max_results: int = 5) -> list[dict[str, str]]:
        self.calls.append((query, max_results))
        return [
            {"url": url, "title": f"Source {index}"}
            for index, url in enumerate(self.urls[:max_results], start=1)
        ]


class FakeReaderTool:
    """Serves fixed page text per URL (a repeated filler page by default) and logs reads."""

    def __init__(self, page_chars: int = PAGE_CHARS) -> None:
        self.page_chars = page_chars
        self.calls: list[tuple[str, int]] = []

    async def read_url(self, url: str, *, max_chars: int = 12000) -> str:
        self.calls.append((url, max_chars))
        page = f"market page for {url} " * 64
        return page[: min(self.page_chars, max_chars)]

    @property
    def read_urls(self) -> list[str]:
        return [url for url, _ in self.calls]


class FakeExtractorTool:
    """Returns one dated finding per URL, plus any malformed items registered for it."""

    def __init__(
        self,
        *,
        tokens_per_extract: int = TOKENS_PER_EXTRACT,
        extra_findings: dict[str, list[object]] | None = None,
        skip_urls: set[str] | None = None,
    ) -> None:
        self.tokens_per_extract = tokens_per_extract
        self.extra_findings = extra_findings or {}
        self.skip_urls = skip_urls or set()
        self.calls: list[str] = []

    async def extract(
        self,
        *,
        url: str,
        title: str,
        content: str,
        topics: list[str],
    ) -> tuple[list[ResearchFinding], int]:
        self.calls.append(url)
        findings: list[object] = []
        if url not in self.skip_urls:
            findings.append(
                ResearchFinding(
                    claim=f"{topics[0]} on this page: {len(content)} chars",
                    value=0.42,
                    unit=FactUnit.RATIO,
                    source_url=url,
                    source_title=title,
                    source_date=SOURCE_DATE,
                )
            )
        findings.extend(self.extra_findings.get(url, []))
        return findings, self.tokens_per_extract


def _request(**overrides: object) -> ResearchRequest:
    payload: dict[str, object] = {
        "niche": "ecommerce",
        "market": "EG",
        "query_topics": ["average order value", "cod return rate"],
        "min_sources": 3,
        "max_sources": 5,
        "token_budget": 8000,
    }
    payload.update(overrides)
    return ResearchRequest(**payload)


def _build_agent(
    *,
    urls: list[str] | None = None,
    page_chars: int = PAGE_CHARS,
    tokens_per_extract: int = TOKENS_PER_EXTRACT,
    extra_findings: dict[str, list[object]] | None = None,
    skip_urls: set[str] | None = None,
) -> tuple[BackgroundResearcherAgent, FakeSearchTool, FakeReaderTool, FakeExtractorTool]:
    search = FakeSearchTool(URLS if urls is None else urls)
    reader = FakeReaderTool(page_chars=page_chars)
    extractor = FakeExtractorTool(
        tokens_per_extract=tokens_per_extract,
        extra_findings=extra_findings,
        skip_urls=skip_urls,
    )
    agent = BackgroundResearcherAgent(
        cache=NicheResearchCache(),
        search_tool=search,
        reader_tool=reader,
        extractor_tool=extractor,
    )
    return agent, search, reader, extractor


def test_fake_tools_satisfy_the_runtime_checkable_protocols() -> None:
    agent, search, reader, extractor = _build_agent()

    assert isinstance(agent, ResearcherProtocol)
    assert isinstance(search, WebSearchToolProtocol)
    assert isinstance(reader, PageReaderToolProtocol)
    assert isinstance(extractor, FindingExtractorProtocol)


@pytest.mark.asyncio
async def test_bundle_cites_unique_dated_sources_up_to_the_ceiling() -> None:
    agent, search, reader, extractor = _build_agent(urls=URLS)  # 8 candidates, ceiling is 5

    bundle = await agent.run_background_research(_request(min_sources=3, max_sources=5))

    # Ceiling: five sources cited, the three remaining candidates were never read.
    assert bundle.sources_used == 5
    assert len({finding.source_url for finding in bundle.findings}) == 5
    assert reader.read_urls == URLS[:5]
    assert len(extractor.calls) == 5

    # One search per topic, each asking for no more hits than the ceiling allows.
    assert len(search.calls) == 2
    assert {max_results for _, max_results in search.calls} == {5}
    assert search.calls[0][0] == "average order value: ecommerce market (EG)"

    # Every finding carries a real URL and a real date; the extractor's fields survive.
    assert all(finding.source_url.startswith("https://") for finding in bundle.findings)
    assert all(finding.source_date == SOURCE_DATE for finding in bundle.findings)
    assert bundle.findings[0].unit == FactUnit.RATIO
    assert bundle.findings[0].value == 0.42

    # Budget: three reads plus three extractions of 100 + 200 tokens each.
    assert bundle.tokens_used == 5 * (PAGE_CHARS // 4 + TOKENS_PER_EXTRACT)
    assert bundle.tokens_used <= bundle.token_budget == 8000
    assert bundle.expires_at > bundle.generated_at

    # The finished bundle is what the orchestrator reads back from the niche cache.
    cached = agent.get_cached_bundle(niche="ecommerce", market="EG")
    assert cached is not None
    assert cached.bundle_id == bundle.bundle_id


@pytest.mark.asyncio
async def test_duplicate_search_hits_are_read_and_cited_once() -> None:
    duplicates = [URLS[0], URLS[0], URLS[1], URLS[1], URLS[2]]
    agent, _, reader, _ = _build_agent(urls=duplicates)

    bundle = await agent.run_background_research(_request(min_sources=3, max_sources=5))

    assert reader.read_urls == URLS[:3]
    assert bundle.sources_used == 3
    assert [finding.source_url for finding in bundle.findings] == URLS[:3]


@pytest.mark.asyncio
async def test_source_floor_is_enforced_instead_of_building_an_invalid_bundle() -> None:
    agent, _, _, _ = _build_agent(urls=URLS[:2])  # only two usable sources exist

    with pytest.raises(InsufficientSourcesError, match="min_sources is 3"):
        await agent.run_background_research(_request(min_sources=3, max_sources=5))

    # Nothing half-built is cached, so the next run retries instead of serving a bad bundle.
    assert agent.get_cached_bundle(niche="ecommerce", market="EG") is None


@pytest.mark.asyncio
async def test_token_budget_cuts_the_loop_before_it_is_exceeded() -> None:
    agent, _, reader, extractor = _build_agent(urls=URLS)  # 300 tokens per source

    bundle = await agent.run_background_research(_request(token_budget=1000))

    # Three sources fit (900 tokens); the fourth read would start below the readable minimum.
    assert reader.read_urls == URLS[:3]
    assert len(extractor.calls) == 3
    assert bundle.sources_used == 3
    assert bundle.tokens_used == 900
    assert bundle.tokens_used <= bundle.token_budget == 1000


@pytest.mark.asyncio
async def test_findings_without_a_source_date_or_url_are_dropped() -> None:
    undated = ResearchFinding.model_construct(
        claim="Undated claim that must not survive",
        source_url=URLS[3],
        source_title="Undated source",
        source_date=None,
    )
    unlinked = ResearchFinding.model_construct(
        claim="Claim without a real link",
        source_url="not-a-url",
        source_title="Broken source",
        source_date=SOURCE_DATE,
    )
    agent, _, reader, _ = _build_agent(
        urls=URLS[:4],
        skip_urls={URLS[3]},
        extra_findings={URLS[3]: [undated, unlinked]},
    )

    bundle = await agent.run_background_research(_request(min_sources=3, max_sources=5))

    # The fourth page was read, but only its malformed findings came back: three sources stand.
    assert reader.read_urls == URLS[:4]
    assert bundle.sources_used == 3
    claims = [finding.claim for finding in bundle.findings]
    assert "Undated claim that must not survive" not in claims
    assert "Claim without a real link" not in claims
    assert all(finding.source_date == SOURCE_DATE for finding in bundle.findings)


@pytest.mark.asyncio
async def test_second_call_returns_the_cached_bundle_without_touching_the_tools() -> None:
    agent, search, reader, extractor = _build_agent(urls=URLS)
    request = _request()

    first = await agent.run_background_research(request)
    calls_before = (len(search.calls), len(reader.calls), len(extractor.calls))

    second = await agent.run_background_research(request)

    assert second.bundle_id == first.bundle_id
    assert isinstance(second, ResearchBundle)
    assert (len(search.calls), len(reader.calls), len(extractor.calls)) == calls_before


@pytest.mark.asyncio
async def test_schedule_background_research_hands_the_job_to_the_event_loop() -> None:
    agent, _, _, _ = _build_agent(urls=URLS)

    task = agent.schedule_background_research(_request())

    assert isinstance(task, asyncio.Task)
    bundle = await task
    assert bundle.sources_used == 5


@pytest.mark.parametrize("missing_tool", ["search_tool", "reader_tool", "extractor_tool"])
@pytest.mark.asyncio
async def test_missing_tool_is_reported_by_name_before_any_tool_call(
    missing_tool: str,
) -> None:
    tools: dict[str, object] = {
        "search_tool": FakeSearchTool(URLS),
        "reader_tool": FakeReaderTool(),
        "extractor_tool": FakeExtractorTool(),
    }
    tools.pop(missing_tool)
    agent = BackgroundResearcherAgent(cache=NicheResearchCache(), **tools)  # type: ignore[arg-type]

    with pytest.raises(ResearcherToolingError, match=missing_tool):
        await agent.run_background_research(_request())

    assert agent.get_cached_bundle(niche="ecommerce", market="EG") is None
