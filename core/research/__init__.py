"""Rita Research Module (`core/research`).

Combines:
  - Background Researcher Agent & Niche Cache (Owner: جشوا)
  - Raw Google Places & Google Trends connectors (Owner: عمر حسين)
"""

from core.research.agent import BackgroundResearcherAgent
from core.research.cache import NicheResearchCache
from core.research.errors import (
    AccessDeniedError,
    InvalidRequestError,
    MalformedResponseError,
    MissingApiKeyError,
    QuotaExceededError,
    RateLimitedError,
    ResearchConnectorError,
    TransportError,
    UpstreamError,
    redact,
)
from core.research.http import HttpResponse, HttpTransport, UrllibTransport
from core.research.places import GooglePlacesConnector, PlaceRecord
from core.research.tools import (
    FindingExtractorProtocol,
    PageReaderToolProtocol,
    WebSearchToolProtocol,
)
from core.research.trends import GoogleTrendsConnector, TrendPoint, TrendsSeries

__all__ = [
    "AccessDeniedError",
    "BackgroundResearcherAgent",
    "FindingExtractorProtocol",
    "GooglePlacesConnector",
    "GoogleTrendsConnector",
    "HttpResponse",
    "HttpTransport",
    "InvalidRequestError",
    "MalformedResponseError",
    "MissingApiKeyError",
    "NicheResearchCache",
    "PageReaderToolProtocol",
    "PlaceRecord",
    "QuotaExceededError",
    "RateLimitedError",
    "ResearchConnectorError",
    "TransportError",
    "TrendPoint",
    "TrendsSeries",
    "UpstreamError",
    "UrllibTransport",
    "WebSearchToolProtocol",
    "redact",
]
