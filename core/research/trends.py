"""Google Trends connector: raw search-interest series, nothing more.

Owner: عمر حسين (`core/research`).

Google publishes no official Trends API, so this connector calls the two public
endpoints the Trends site itself calls: `api/explore` to get the widget token,
then `api/widgetdata/multiline` to get the weekly interest values. It returns
the numbers as Google sent them, with the keywords, the fetch time, the source
and both raw payloads attached. It does not smooth, normalise, index or
interpret the series: that is the competitor module's job.

The endpoint is undocumented and Google throttles it hard, so the connector
sends exactly two requests per call, never retries, and raises
`RateLimitedError` (with the provider's `Retry-After` when it sends one) so the
caller decides when to try again.
"""

from __future__ import annotations

import json
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from core.research.errors import InvalidRequestError, MalformedResponseError
from core.research.http import HttpTransport, UrllibTransport, json_response

EXPLORE_URL = "https://trends.google.com/trends/api/explore"
TIMELINE_URL = "https://trends.google.com/trends/api/widgetdata/multiline"

# Trends accepts at most five keywords in one comparison.
MAX_KEYWORDS = 5
# Both endpoints prefix their JSON with this, to defeat naive JSON hijacking.
JSON_PREFIX = ")]}',"


@dataclass(frozen=True)
class TrendPoint:
    """One period of the series: Google's label, its epoch time and the values."""

    period: str
    timestamp: datetime | None
    values: tuple[int, ...]


@dataclass(frozen=True)
class TrendsSeries:
    """One interest-over-time series for a keyword comparison."""

    query: tuple[str, ...]
    fetched_at: datetime
    source: str
    geo: str
    timeframe: str
    points: tuple[TrendPoint, ...]
    raw_explore: dict[str, Any] = field(default_factory=dict)
    raw_timeline: dict[str, Any] = field(default_factory=dict)

    def as_dict(self) -> dict[str, Any]:
        """Plain dict for JSON storage; serialize datetimes with `default=str`."""
        return {
            "query": list(self.query),
            "fetched_at": self.fetched_at,
            "source": self.source,
            "geo": self.geo,
            "timeframe": self.timeframe,
            "points": [
                {"period": p.period, "timestamp": p.timestamp, "values": list(p.values)}
                for p in self.points
            ],
            "raw_explore": self.raw_explore,
            "raw_timeline": self.raw_timeline,
        }


class GoogleTrendsConnector:
    """Typed client for one Trends comparison. Two requests per call, no retry."""

    source = "google_trends"

    def __init__(
        self,
        *,
        transport: HttpTransport | None = None,
        clock: Callable[[], datetime] | None = None,
        timeout_seconds: float = 15.0,
        language: str = "en-US",
        timezone_offset_minutes: int = 0,
    ) -> None:
        self._transport = transport or UrllibTransport()
        self._clock = clock or (lambda: datetime.now(UTC))
        self._timeout = timeout_seconds
        self._language = language
        self._timezone = timezone_offset_minutes

    def interest_over_time(
        self,
        keywords: Sequence[str],
        *,
        geo: str = "EG",
        timeframe: str = "today 12-m",
    ) -> TrendsSeries:
        """Return the weekly search-interest series for 1..5 keywords."""
        terms = tuple(str(word).strip() for word in keywords if str(word).strip())
        if not terms:
            raise InvalidRequestError(
                f"{self.source} needs at least one keyword",
                source=self.source,
                detail="keywords were empty",
            )
        if len(terms) > MAX_KEYWORDS:
            raise InvalidRequestError(
                f"{self.source} compares at most {MAX_KEYWORDS} keywords",
                source=self.source,
                detail=f"got {len(terms)}",
            )
        explore_request = {
            "comparisonItem": [
                {"keyword": term, "geo": geo, "time": timeframe} for term in terms
            ],
            "category": 0,
            "property": "",
        }
        explore = self._get(EXPLORE_URL, {"req": json.dumps(explore_request)})
        widget = _timeseries_widget(explore, source=self.source)
        widget_request = widget.get("request")
        token = widget.get("token")
        if not isinstance(widget_request, dict) or not isinstance(token, str) or not token:
            raise MalformedResponseError(
                f"{self.source} returned a TIMESERIES widget without a request or token",
                source=self.source,
            )
        timeline = self._get(
            TIMELINE_URL,
            {"req": json.dumps(widget_request), "token": token},
        )
        return TrendsSeries(
            query=terms,
            fetched_at=self._clock(),
            source=self.source,
            geo=geo,
            timeframe=timeframe,
            points=_points(timeline, source=self.source),
            raw_explore=explore,
            raw_timeline=timeline,
        )

    def _get(self, url: str, params: dict[str, str]) -> dict[str, Any]:
        headers = {
            "Accept": "application/json",
            "User-Agent": "Mozilla/5.0 (compatible; Rita/0.1; research connector)",
        }
        request_params = {
            "hl": self._language,
            "tz": str(self._timezone),
            **params,
        }
        response = self._transport.get(
            url,
            params=request_params,
            headers=headers,
            timeout=self._timeout,
        )
        return json_response(response, source=self.source, prefix=JSON_PREFIX)


def _timeseries_widget(payload: dict[str, Any], *, source: str) -> dict[str, Any]:
    widgets = payload.get("widgets")
    if not isinstance(widgets, list):
        raise MalformedResponseError(
            f"{source} returned no 'widgets' list",
            source=source,
        )
    for widget in widgets:
        if isinstance(widget, dict) and widget.get("id") == "TIMESERIES":
            return widget
    raise MalformedResponseError(
        f"{source} returned no TIMESERIES widget for this comparison",
        source=source,
    )


def _points(payload: dict[str, Any], *, source: str) -> tuple[TrendPoint, ...]:
    default = payload.get("default")
    if not isinstance(default, dict):
        raise MalformedResponseError(
            f"{source} returned no 'default' object in the timeline",
            source=source,
        )
    rows = default.get("timelineData")
    if not isinstance(rows, list):
        raise MalformedResponseError(
            f"{source} returned no 'timelineData' list",
            source=source,
        )
    points: list[TrendPoint] = []
    for row in rows:
        if not isinstance(row, dict):
            raise MalformedResponseError(
                f"{source} returned a timeline row that is not an object",
                source=source,
            )
        values = row.get("value")
        if not isinstance(values, list):
            raise MalformedResponseError(
                f"{source} returned a timeline row without a 'value' list",
                source=source,
            )
        epoch = row.get("time")
        points.append(
            TrendPoint(
                period=str(row.get("formattedTime", "")),
                timestamp=datetime.fromtimestamp(int(epoch), UTC) if epoch else None,
                values=tuple(int(value) for value in values),
            )
        )
    return tuple(points)
