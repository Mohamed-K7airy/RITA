"""Per-Niche TTL Cache for Background Researcher (`core/research/cache.py` — Owner: جشوا)."""

from __future__ import annotations

from datetime import UTC, datetime

from core.contracts.research import ResearchBundle


class NicheResearchCache:
    """In-memory per-(niche, market) TTL cache (swap/back with Redis or Postgres in prod)."""

    def __init__(self) -> None:
        self._bundles: dict[tuple[str, str], ResearchBundle] = {}

    @staticmethod
    def _key(niche: str, market: str) -> tuple[str, str]:
        return (niche.strip().lower(), market.strip().upper())

    def get(self, *, niche: str, market: str = "EG") -> ResearchBundle | None:
        """Return fresh cached ResearchBundle, or None if missing/expired."""
        bundle = self._bundles.get(self._key(niche, market))
        if bundle is None:
            return None
        if not bundle.is_fresh(datetime.now(UTC)):
            self._bundles.pop(self._key(niche, market), None)
            return None
        return bundle

    def put(self, bundle: ResearchBundle) -> None:
        """Store a validated ResearchBundle in the niche cache."""
        self._bundles[self._key(bundle.niche, bundle.market)] = bundle
