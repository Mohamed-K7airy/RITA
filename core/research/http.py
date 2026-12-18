"""The one HTTP surface the research connectors use (`core/research`).

Owner: عمر حسين.

Each connector takes an `HttpTransport`, so tests swap the network for a fake
and nothing in the suite opens a socket. The default transport is stdlib
`urllib`: one request per call, no retry loop, and an HTTP error response is
returned to the caller instead of raised, so the connector can turn a status
code into its own error type.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Protocol, runtime_checkable

from core.research.errors import (
    AccessDeniedError,
    InvalidRequestError,
    MalformedResponseError,
    QuotaExceededError,
    RateLimitedError,
    TransportError,
    UpstreamError,
    redact,
)


@dataclass(frozen=True)
class HttpResponse:
    """One HTTP response: status, body text and lower-cased headers."""

    status_code: int
    text: str = ""
    headers: dict[str, str] = field(default_factory=dict)


@runtime_checkable
class HttpTransport(Protocol):
    """One GET or POST. No retry, no redirect handling of our own."""

    def get(
        self,
        url: str,
        *,
        params: dict[str, str],
        headers: dict[str, str],
        timeout: float,
    ) -> HttpResponse: ...

    def post(
        self,
        url: str,
        *,
        json_body: dict[str, Any],
        headers: dict[str, str],
        timeout: float,
    ) -> HttpResponse: ...


class UrllibTransport:
    """Default transport: stdlib urllib, no retry, no cookie jar."""

    def get(
        self,
        url: str,
        *,
        params: dict[str, str],
        headers: dict[str, str],
        timeout: float,
    ) -> HttpResponse:
        return self._request(url, params=params, body=None, headers=headers, timeout=timeout)

    def post(
        self,
        url: str,
        *,
        json_body: dict[str, Any],
        headers: dict[str, str],
        timeout: float,
    ) -> HttpResponse:
        body = json.dumps(json_body).encode("utf-8")
        return self._request(url, params={}, body=body, headers=headers, timeout=timeout)

    def _request(
        self,
        url: str,
        *,
        params: dict[str, str],
        body: bytes | None,
        headers: dict[str, str],
        timeout: float,
    ) -> HttpResponse:
        full_url = f"{url}?{urllib.parse.urlencode(params)}" if params else url
        request = urllib.request.Request(
            full_url,
            data=body,
            headers=headers,
            method="POST" if body is not None else "GET",
        )
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return HttpResponse(
                    status_code=response.status,
                    text=response.read().decode("utf-8", "replace"),
                    headers={k.lower(): v for k, v in response.headers.items()},
                )
        except urllib.error.HTTPError as error:
            text = error.read().decode("utf-8", "replace") if error.fp else ""
            error_headers = {k.lower(): v for k, v in (error.headers or {}).items()}
            return HttpResponse(status_code=error.code, text=text, headers=error_headers)
        except (urllib.error.URLError, TimeoutError, OSError) as error:
            raise TransportError(
                f"{url} did not answer",
                source="http",
                detail=str(error),
            ) from error


def json_response(
    response: HttpResponse,
    *,
    source: str,
    secrets: tuple[str, ...] = (),
    prefix: str = "",
) -> dict[str, Any]:
    """Turn a status code into a typed error, then parse the JSON body."""
    status = response.status_code
    detail = redact(response.text[:800], secrets)
    if status == 200:
        return _parse_body(response.text, source=source, prefix=prefix, detail=detail)
    if status == 429:
        raise RateLimitedError(
            source=source,
            retry_after_seconds=_retry_after(response.headers),
            detail=detail,
        )
    if status in (401, 403):
        lowered = response.text.lower()
        quota_reasons = ("quota", "resource_exhausted", "ratelimit", "rate limit")
        if any(reason in lowered for reason in quota_reasons):
            raise QuotaExceededError(
                f"{source} quota is exhausted (HTTP {status})",
                source=source,
                status_code=status,
                detail=detail,
            )
        raise AccessDeniedError(
            f"{source} refused the request (HTTP {status})",
            source=source,
            status_code=status,
            detail=detail,
        )
    if status == 400:
        raise InvalidRequestError(
            f"{source} rejected the request (HTTP 400)",
            source=source,
            status_code=status,
            detail=detail,
        )
    raise UpstreamError(
        f"{source} failed upstream (HTTP {status})",
        source=source,
        status_code=status,
        detail=detail,
    )


def _parse_body(text: str, *, source: str, prefix: str, detail: str) -> dict[str, Any]:
    body = text
    if prefix and body.startswith(prefix):
        body = body[len(prefix) :].lstrip()
    try:
        payload = json.loads(body or "{}")
    except json.JSONDecodeError as error:
        raise MalformedResponseError(
            f"{source} returned a body that is not JSON",
            source=source,
            detail=detail,
        ) from error
    if not isinstance(payload, dict):
        raise MalformedResponseError(
            f"{source} returned JSON that is not an object",
            source=source,
            detail=detail,
        )
    return payload


def _retry_after(headers: dict[str, str]) -> float | None:
    raw = headers.get("retry-after")
    if not raw:
        return None
    try:
        return float(raw)
    except ValueError:
        return None
