"""Google Trends connector: every path, with the network replaced by a fake."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any

import pytest

from core.research.errors import (
    InvalidRequestError,
    MalformedResponseError,
    RateLimitedError,
    UpstreamError,
)
from core.research.http import HttpResponse
from core.research.trends import (
    EXPLORE_URL,
    JSON_PREFIX,
    MAX_KEYWORDS,
    TIMELINE_URL,
    GoogleTrendsConnector,
)

FIXED_NOW = datetime(2026, 12, 16, 19, 0, tzinfo=UTC)

WIDGET_REQUEST = {
    "time": "today 12-m",
    "resolution": "WEEK",
    "locale": "en-US",
    "comparisonItem": [{"keyword": "coffee", "geo": "EG", "time": "today 12-m"}],
}

EXPLORE_PAYLOAD = {
    "widgets": [
        {"id": "GEO_MAP", "token": "other", "request": {}},
        {"id": "TIMESERIES", "token": "TOKEN-1", "request": WIDGET_REQUEST},
    ]
}

TIMELINE_PAYLOAD = {
    "default": {
        "timelineData": [
            {"time": "1765000000", "formattedTime": "Dec 6 - Dec 12, 2026", "value": [42]},
            {"time": "1765604800", "formattedTime": "Dec 13 - Dec 19, 2026", "value": [57]},
        ]
    }
}


class FakeTransport:
    """Records every call and returns prepared responses in order."""

    def __init__(self, *responses: HttpResponse) -> None:
        self.responses = list(responses)
        self.calls: list[dict[str, Any]] = []

    def get(
        self,
        url: str,
        *,
        params: dict[str, str],
        headers: dict[str, str],
        timeout: float,
    ) -> HttpResponse:
        self.calls.append({"url": url, "params": params, "headers": headers})
        return self.responses.pop(0)

    def post(
        self,
        url: str,
        *,
        json_body: dict[str, Any],
        headers: dict[str, str],
        timeout: float,
    ) -> HttpResponse:
        raise AssertionError("the Trends connector must not send a POST")


def prefixed(payload: dict[str, Any]) -> HttpResponse:
    return HttpResponse(status_code=200, text=JSON_PREFIX + "\n" + json.dumps(payload))


def connector(transport: FakeTransport) -> GoogleTrendsConnector:
    return GoogleTrendsConnector(transport=transport, clock=lambda: FIXED_NOW)


def test_series_carries_query_time_source_and_points() -> None:
    transport = FakeTransport(prefixed(EXPLORE_PAYLOAD), prefixed(TIMELINE_PAYLOAD))
    series = connector(transport).interest_over_time(["coffee"], geo="EG")

    assert series.query == ("coffee",)
    assert series.fetched_at == FIXED_NOW
    assert series.source == "google_trends"
    assert series.geo == "EG"
    assert series.timeframe == "today 12-m"
    assert len(series.points) == 2
    assert series.points[0].period == "Dec 6 - Dec 12, 2026"
    assert series.points[0].values == (42,)
    assert series.points[1].values == (57,)
    assert series.points[0].timestamp == datetime.fromtimestamp(1765000000, UTC)
    assert series.raw_timeline == TIMELINE_PAYLOAD


def test_two_requests_only_and_no_retry() -> None:
    transport = FakeTransport(prefixed(EXPLORE_PAYLOAD), prefixed(TIMELINE_PAYLOAD))
    connector(transport).interest_over_time(["coffee"])
    assert [call["url"] for call in transport.calls] == [EXPLORE_URL, TIMELINE_URL]


def test_explore_request_carries_geo_and_timeframe() -> None:
    transport = FakeTransport(prefixed(EXPLORE_PAYLOAD), prefixed(TIMELINE_PAYLOAD))
    connector(transport).interest_over_time(["coffee", "tea"], geo="SA", timeframe="today 3-m")

    sent = json.loads(transport.calls[0]["params"]["req"])
    assert sent["comparisonItem"] == [
        {"keyword": "coffee", "geo": "SA", "time": "today 3-m"},
        {"keyword": "tea", "geo": "SA", "time": "today 3-m"},
    ]
    assert transport.calls[1]["params"]["token"] == "TOKEN-1"


def test_json_prefix_is_stripped() -> None:
    transport = FakeTransport(prefixed(EXPLORE_PAYLOAD), prefixed(TIMELINE_PAYLOAD))
    series = connector(transport).interest_over_time(["coffee"])
    assert series.points


def test_unprefixed_json_is_accepted_too() -> None:
    transport = FakeTransport(
        HttpResponse(status_code=200, text=json.dumps(EXPLORE_PAYLOAD)),
        HttpResponse(status_code=200, text=json.dumps(TIMELINE_PAYLOAD)),
    )
    assert connector(transport).interest_over_time(["coffee"]).points


def test_missing_timeseries_widget_is_typed() -> None:
    transport = FakeTransport(prefixed({"widgets": [{"id": "GEO_MAP"}]}))
    with pytest.raises(MalformedResponseError):
        connector(transport).interest_over_time(["coffee"])


def test_missing_timeline_data_is_typed() -> None:
    transport = FakeTransport(prefixed(EXPLORE_PAYLOAD), prefixed({"default": {}}))
    with pytest.raises(MalformedResponseError):
        connector(transport).interest_over_time(["coffee"])


def test_rate_limit_is_typed_and_not_retried() -> None:
    transport = FakeTransport(
        HttpResponse(status_code=429, text="too many requests", headers={"retry-after": "60"})
    )
    with pytest.raises(RateLimitedError) as caught:
        connector(transport).interest_over_time(["coffee"])
    assert caught.value.retry_after_seconds == 60.0
    assert len(transport.calls) == 1


def test_server_error_is_typed() -> None:
    transport = FakeTransport(HttpResponse(status_code=500, text="boom"))
    with pytest.raises(UpstreamError):
        connector(transport).interest_over_time(["coffee"])


def test_empty_keywords_are_rejected_before_the_request() -> None:
    transport = FakeTransport()
    with pytest.raises(InvalidRequestError):
        connector(transport).interest_over_time(["  ", ""])
    assert transport.calls == []


def test_too_many_keywords_are_rejected() -> None:
    transport = FakeTransport()
    with pytest.raises(InvalidRequestError):
        connector(transport).interest_over_time([f"kw{i}" for i in range(MAX_KEYWORDS + 1)])
    assert transport.calls == []


def test_series_as_dict_is_json_ready() -> None:
    transport = FakeTransport(prefixed(EXPLORE_PAYLOAD), prefixed(TIMELINE_PAYLOAD))
    payload = connector(transport).interest_over_time(["coffee"]).as_dict()
    assert json.dumps(payload, default=str)
    assert payload["source"] == "google_trends"
    assert payload["points"][0]["values"] == [42]
