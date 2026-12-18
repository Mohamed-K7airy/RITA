"""Google Places (New) connector: raw competitor place data, nothing more.

Owner: عمر حسين (`core/research`).

One Places API request per call, parsed into `PlaceRecord`s. Each record keeps
the query it answered, the time it was fetched, the source it came from and the
provider's own JSON object untouched, so a later verifier can trace a number
back to what Google actually returned. The connector does not score, rank,
compare or summarise anything: the competitor saturation index (`مؤشر التشبع`)
is a separate module that reads these records.

The API key is read from `GOOGLE_PLACES_API_KEY` and travels only in the
`X-Goog-Api-Key` header. It is never placed in a URL, a record, a log line, an
error message or a package file. When the variable is missing the connector
raises `MissingApiKeyError` at construction: it never answers with an empty
list that would read as "no competitors".
"""

from __future__ import annotations

import os
from collections.abc import Callable
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from typing import Any

from core.research.errors import (
    InvalidRequestError,
    MalformedResponseError,
    MissingApiKeyError,
)
from core.research.http import HttpResponse, HttpTransport, UrllibTransport, json_response

API_KEY_ENV_VAR = "GOOGLE_PLACES_API_KEY"
TEXT_SEARCH_URL = "https://places.googleapis.com/v1/places:searchText"
NEARBY_SEARCH_URL = "https://places.googleapis.com/v1/places:searchNearby"

# Only the fields the competitor module needs, so the response stays small and
# the billable SKU stays on the cheapest tier that still has what we need.
FIELD_MASK = ",".join(
    (
        "places.id",
        "places.displayName",
        "places.formattedAddress",
        "places.location",
        "places.rating",
        "places.userRatingCount",
        "places.businessStatus",
        "places.priceLevel",
        "places.types",
        "places.googleMapsUri",
    )
)

MAX_RESULTS_PER_REQUEST = 20
MAX_RADIUS_METERS = 50000


@dataclass(frozen=True)
class PlaceRecord:
    """One place exactly as Google returned it, plus where and when it came from."""

    query: str
    fetched_at: datetime
    source: str
    place_id: str
    name: str
    formatted_address: str
    latitude: float | None
    longitude: float | None
    rating: float | None
    user_rating_count: int | None
    business_status: str | None
    price_level: str | None
    types: tuple[str, ...]
    google_maps_uri: str | None
    raw: dict[str, Any]

    def as_dict(self) -> dict[str, Any]:
        """Plain dict for JSON storage; serialize `fetched_at` with `default=str`."""
        return asdict(self)


class GooglePlacesConnector:
    """Typed client for the two Places endpoints Rita needs. No retry, no cache."""

    source = "google_places"

    def __init__(
        self,
        *,
        api_key: str | None = None,
        transport: HttpTransport | None = None,
        clock: Callable[[], datetime] | None = None,
        timeout_seconds: float = 10.0,
        language_code: str = "en",
        region_code: str = "EG",
    ) -> None:
        key = api_key if api_key is not None else os.environ.get(API_KEY_ENV_VAR, "")
        key = key.strip()
        if not key:
            raise MissingApiKeyError(source=self.source, env_var=API_KEY_ENV_VAR)
        self._api_key = key
        self._transport = transport or UrllibTransport()
        self._clock = clock or (lambda: datetime.now(UTC))
        self._timeout = timeout_seconds
        self._language = language_code
        self._region = region_code

    def search_text(self, query: str, *, max_results: int = 10) -> list[PlaceRecord]:
        """Search places by free text, e.g. "coffee shop in Manfalut"."""
        text = query.strip()
        if not text:
            raise InvalidRequestError(
                f"{self.source} needs a non-empty query",
                source=self.source,
                detail="query was empty",
            )
        self._check_max_results(max_results)
        payload = self._post(
            TEXT_SEARCH_URL,
            {
                "textQuery": text,
                "maxResultCount": int(max_results),
                "languageCode": self._language,
                "regionCode": self._region,
            },
        )
        return self._records(payload, query=text)

    def search_nearby(
        self,
        *,
        latitude: float,
        longitude: float,
        radius_meters: int,
        max_results: int = 10,
        included_types: tuple[str, ...] = (),
    ) -> list[PlaceRecord]:
        """Search places inside a circle around a point."""
        if not 1 <= radius_meters <= MAX_RADIUS_METERS:
            raise InvalidRequestError(
                f"{self.source} radius must be 1..{MAX_RADIUS_METERS} metres",
                source=self.source,
                detail=f"radius_meters={radius_meters}",
            )
        self._check_max_results(max_results)
        body: dict[str, Any] = {
            "locationRestriction": {
                "circle": {
                    "center": {"latitude": latitude, "longitude": longitude},
                    "radius": float(radius_meters),
                }
            },
            "maxResultCount": int(max_results),
            "languageCode": self._language,
            "regionCode": self._region,
        }
        if included_types:
            body["includedTypes"] = list(included_types)
        payload = self._post(NEARBY_SEARCH_URL, body)
        query = f"nearby:{latitude},{longitude}@{radius_meters}m"
        return self._records(payload, query=query)

    def _post(self, url: str, body: dict[str, Any]) -> dict[str, Any]:
        headers = {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": self._api_key,
            "X-Goog-FieldMask": FIELD_MASK,
        }
        response: HttpResponse = self._transport.post(
            url,
            json_body=body,
            headers=headers,
            timeout=self._timeout,
        )
        return json_response(response, source=self.source, secrets=(self._api_key,))

    def _records(self, payload: dict[str, Any], *, query: str) -> list[PlaceRecord]:
        places = payload.get("places", [])
        if not isinstance(places, list):
            raise MalformedResponseError(
                f"{self.source} returned a 'places' value that is not a list",
                source=self.source,
            )
        fetched_at = self._clock()
        records: list[PlaceRecord] = []
        for place in places:
            if not isinstance(place, dict):
                raise MalformedResponseError(
                    f"{self.source} returned a place that is not an object",
                    source=self.source,
                )
            records.append(self._record(place, query=query, fetched_at=fetched_at))
        return records

    def _record(
        self,
        place: dict[str, Any],
        *,
        query: str,
        fetched_at: datetime,
    ) -> PlaceRecord:
        location = place.get("location") or {}
        display = place.get("displayName") or {}
        return PlaceRecord(
            query=query,
            fetched_at=fetched_at,
            source=self.source,
            place_id=str(place.get("id", "")),
            name=str(display.get("text", "")),
            formatted_address=str(place.get("formattedAddress", "")),
            latitude=_opt_float(location.get("latitude")),
            longitude=_opt_float(location.get("longitude")),
            rating=_opt_float(place.get("rating")),
            user_rating_count=_opt_int(place.get("userRatingCount")),
            business_status=_opt_str(place.get("businessStatus")),
            price_level=_opt_str(place.get("priceLevel")),
            types=tuple(str(item) for item in (place.get("types") or ())),
            google_maps_uri=_opt_str(place.get("googleMapsUri")),
            raw=dict(place),
        )

    def _check_max_results(self, max_results: int) -> None:
        if not 1 <= max_results <= MAX_RESULTS_PER_REQUEST:
            raise InvalidRequestError(
                f"{self.source} returns 1..{MAX_RESULTS_PER_REQUEST} places per request",
                source=self.source,
                detail=f"max_results={max_results}",
            )


def _opt_float(value: Any) -> float | None:
    return None if value is None else float(value)


def _opt_int(value: Any) -> int | None:
    return None if value is None else int(value)


def _opt_str(value: Any) -> str | None:
    return None if value is None else str(value)
