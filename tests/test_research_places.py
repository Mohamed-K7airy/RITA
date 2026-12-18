"""Google Places connector: every path, with the network replaced by a fake."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any

import pytest

from core.research.errors import (
    AccessDeniedError,
    InvalidRequestError,
    MalformedResponseError,
    MissingApiKeyError,
    QuotaExceededError,
    RateLimitedError,
    UpstreamError,
)
from core.research.http import HttpResponse
from core.research.places import (
    API_KEY_ENV_VAR,
    FIELD_MASK,
    MAX_RESULTS_PER_REQUEST,
    NEARBY_SEARCH_URL,
    TEXT_SEARCH_URL,
    GooglePlacesConnector,
)

FIXED_NOW = datetime(2026, 12, 16, 18, 30, tzinfo=UTC)
TEST_KEY = "unit-test-key-value"

PLACE = {
    "id": "ChIJtestplace",
    "displayName": {"text": "Cairo Kitchen", "languageCode": "en"},
    "formattedAddress": "12 Talaat Harb, Cairo",
    "location": {"latitude": 30.0459, "longitude": 31.2404},
    "rating": 4.3,
    "userRatingCount": 210,
    "businessStatus": "OPERATIONAL",
    "priceLevel": "PRICE_LEVEL_MODERATE",
    "types": ["restaurant", "food"],
    "googleMapsUri": "https://maps.google.com/?cid=1",
}


class FakeTransport:
    """Records every call and returns prepared responses in order."""

    def __init__(self, *responses: HttpResponse) -> None:
        self.responses = list(responses)
        self.calls: list[dict[str, Any]] = []

    def post(
        self,
        url: str,
        *,
        json_body: dict[str, Any],
        headers: dict[str, str],
        timeout: float,
    ) -> HttpResponse:
        self.calls.append(
            {"url": url, "body": json_body, "headers": headers, "timeout": timeout}
        )
        return self.responses.pop(0)

    def get(
        self,
        url: str,
        *,
        params: dict[str, str],
        headers: dict[str, str],
        timeout: float,
    ) -> HttpResponse:
        raise AssertionError("the Places connector must not send a GET")


def ok(payload: dict[str, Any]) -> HttpResponse:
    return HttpResponse(status_code=200, text=json.dumps(payload))


def connector(transport: FakeTransport) -> GooglePlacesConnector:
    return GooglePlacesConnector(
        api_key=TEST_KEY,
        transport=transport,
        clock=lambda: FIXED_NOW,
    )


def test_missing_key_raises_instead_of_returning_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv(API_KEY_ENV_VAR, raising=False)
    with pytest.raises(MissingApiKeyError) as caught:
        GooglePlacesConnector()
    assert API_KEY_ENV_VAR in str(caught.value)
    assert caught.value.env_var == API_KEY_ENV_VAR


def test_blank_key_in_environment_is_missing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(API_KEY_ENV_VAR, "   ")
    with pytest.raises(MissingApiKeyError):
        GooglePlacesConnector()


def test_key_is_read_from_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(API_KEY_ENV_VAR, TEST_KEY)
    transport = FakeTransport(ok({"places": []}))
    GooglePlacesConnector(transport=transport).search_text("coffee")
    assert transport.calls[0]["headers"]["X-Goog-Api-Key"] == TEST_KEY


def test_key_never_appears_in_the_url() -> None:
    transport = FakeTransport(ok({"places": []}))
    connector(transport).search_text("coffee")
    assert TEST_KEY not in transport.calls[0]["url"]


def test_records_carry_query_timestamp_source_and_raw_payload() -> None:
    transport = FakeTransport(ok({"places": [PLACE]}))
    records = connector(transport).search_text("coffee shop in Manfalut")

    assert len(records) == 1
    record = records[0]
    assert record.query == "coffee shop in Manfalut"
    assert record.fetched_at == FIXED_NOW
    assert record.source == "google_places"
    assert record.place_id == "ChIJtestplace"
    assert record.name == "Cairo Kitchen"
    assert record.formatted_address == "12 Talaat Harb, Cairo"
    assert record.latitude == pytest.approx(30.0459)
    assert record.longitude == pytest.approx(31.2404)
    assert record.rating == pytest.approx(4.3)
    assert record.user_rating_count == 210
    assert record.business_status == "OPERATIONAL"
    assert record.price_level == "PRICE_LEVEL_MODERATE"
    assert record.types == ("restaurant", "food")
    assert record.google_maps_uri == "https://maps.google.com/?cid=1"
    assert record.raw == PLACE


def test_record_as_dict_is_json_ready() -> None:
    transport = FakeTransport(ok({"places": [PLACE]}))
    payload = connector(transport).search_text("coffee")[0].as_dict()
    assert json.dumps(payload, default=str)
    assert payload["source"] == "google_places"


def test_request_body_and_field_mask() -> None:
    transport = FakeTransport(ok({"places": []}))
    connector(transport).search_text("coffee", max_results=5)

    call = transport.calls[0]
    assert call["url"] == TEXT_SEARCH_URL
    assert call["body"]["textQuery"] == "coffee"
    assert call["body"]["maxResultCount"] == 5
    assert call["headers"]["X-Goog-FieldMask"] == FIELD_MASK
    assert "places.rating" in FIELD_MASK


def test_empty_places_is_an_empty_list() -> None:
    transport = FakeTransport(ok({"places": []}))
    assert connector(transport).search_text("nobody here") == []


def test_rate_limit_is_typed_and_carries_retry_after() -> None:
    transport = FakeTransport(
        HttpResponse(status_code=429, text="slow down", headers={"retry-after": "30"})
    )
    with pytest.raises(RateLimitedError) as caught:
        connector(transport).search_text("coffee")
    assert caught.value.retry_after_seconds == 30.0
    assert caught.value.status_code == 429


def test_rate_limit_is_not_retried() -> None:
    transport = FakeTransport(HttpResponse(status_code=429, text="slow down"))
    with pytest.raises(RateLimitedError):
        connector(transport).search_text("coffee")
    assert len(transport.calls) == 1


def test_quota_refusal_is_its_own_error() -> None:
    body = json.dumps({"error": {"status": "RESOURCE_EXHAUSTED", "message": "quota exceeded"}})
    transport = FakeTransport(HttpResponse(status_code=403, text=body))
    with pytest.raises(QuotaExceededError):
        connector(transport).search_text("coffee")


def test_rejected_key_is_its_own_error() -> None:
    body = json.dumps({"error": {"status": "PERMISSION_DENIED", "message": "API_KEY_INVALID"}})
    transport = FakeTransport(HttpResponse(status_code=403, text=body))
    with pytest.raises(AccessDeniedError):
        connector(transport).search_text("coffee")


def test_bad_request_is_typed() -> None:
    transport = FakeTransport(HttpResponse(status_code=400, text='{"error": "bad field"}'))
    with pytest.raises(InvalidRequestError):
        connector(transport).search_text("coffee")


def test_server_error_is_typed() -> None:
    transport = FakeTransport(HttpResponse(status_code=503, text="unavailable"))
    with pytest.raises(UpstreamError) as caught:
        connector(transport).search_text("coffee")
    assert caught.value.status_code == 503


def test_body_that_is_not_json_is_typed() -> None:
    transport = FakeTransport(HttpResponse(status_code=200, text="<html>oops</html>"))
    with pytest.raises(MalformedResponseError):
        connector(transport).search_text("coffee")


def test_key_echoed_by_provider_is_redacted_from_the_error() -> None:
    body = json.dumps({"error": {"message": f"key {TEST_KEY} is invalid"}})
    transport = FakeTransport(HttpResponse(status_code=400, text=body))
    with pytest.raises(InvalidRequestError) as caught:
        connector(transport).search_text("coffee")
    assert TEST_KEY not in str(caught.value)
    assert "***" in str(caught.value)


def test_empty_query_is_rejected_before_the_request() -> None:
    transport = FakeTransport()
    with pytest.raises(InvalidRequestError):
        connector(transport).search_text("   ")
    assert transport.calls == []


@pytest.mark.parametrize("max_results", [0, MAX_RESULTS_PER_REQUEST + 1])
def test_max_results_out_of_range_is_rejected(max_results: int) -> None:
    transport = FakeTransport()
    with pytest.raises(InvalidRequestError):
        connector(transport).search_text("coffee", max_results=max_results)
    assert transport.calls == []


def test_nearby_search_sends_a_circle() -> None:
    transport = FakeTransport(ok({"places": [PLACE]}))
    records = connector(transport).search_nearby(
        latitude=27.18,
        longitude=31.18,
        radius_meters=1500,
        max_results=10,
        included_types=("restaurant",),
    )

    call = transport.calls[0]
    assert call["url"] == NEARBY_SEARCH_URL
    circle = call["body"]["locationRestriction"]["circle"]
    assert circle["center"] == {"latitude": 27.18, "longitude": 31.18}
    assert circle["radius"] == 1500.0
    assert call["body"]["includedTypes"] == ["restaurant"]
    assert records[0].query == "nearby:27.18,31.18@1500m"


def test_nearby_radius_out_of_range_is_rejected() -> None:
    transport = FakeTransport()
    with pytest.raises(InvalidRequestError):
        connector(transport).search_nearby(latitude=1.0, longitude=1.0, radius_meters=0)
    assert transport.calls == []


def test_places_value_that_is_not_a_list_is_typed() -> None:
    transport = FakeTransport(ok({"places": "nope"}))
    with pytest.raises(MalformedResponseError):
        connector(transport).search_text("coffee")
