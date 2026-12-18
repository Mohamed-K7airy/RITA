"""Typed errors for the research connectors (`core/research`).

Owner: عمر حسين.

A connector never retries on its own. A rate limit, a quota refusal or a
rejected key is raised as its own error type carrying what the caller needs to
decide what to do next, so a refusal can never look like "no competitors
found". Every message is built from a detail string that has already been
through `redact`, so an API key a provider echoes back can never reach a log
line, an error report or a report payload.
"""

from __future__ import annotations


def redact(text: str, secrets: tuple[str, ...]) -> str:
    """Replace every occurrence of a secret with `***`."""
    out = text
    for secret in secrets:
        if secret:
            out = out.replace(secret, "***")
    return out


class ResearchConnectorError(Exception):
    """Base class for a connector failure the caller can tell apart."""

    code = "research_error"

    def __init__(
        self,
        message: str = "",
        *,
        source: str = "",
        status_code: int | None = None,
        detail: str = "",
    ) -> None:
        text = message or f"{source} request failed ({self.code})"
        if detail:
            text = f"{text}: {detail}"
        super().__init__(text)
        self.source = source
        self.status_code = status_code
        self.detail = detail


class MissingApiKeyError(ResearchConnectorError):
    """The key is not in the environment, so no request is sent at all."""

    code = "missing_api_key"

    def __init__(self, *, source: str, env_var: str) -> None:
        super().__init__(
            f"{source} needs an API key: set the {env_var} environment variable. "
            "No request was sent and no empty result was returned.",
            source=source,
        )
        self.env_var = env_var


class AccessDeniedError(ResearchConnectorError):
    """HTTP 401/403 without a quota reason: the key or the caller was refused."""

    code = "access_denied"


class RateLimitedError(ResearchConnectorError):
    """HTTP 429. `retry_after_seconds` is the provider's own hint, when it sends one."""

    code = "rate_limited"

    def __init__(
        self,
        *,
        source: str,
        retry_after_seconds: float | None = None,
        detail: str = "",
    ) -> None:
        if retry_after_seconds is None:
            message = f"{source} rate limited the request (HTTP 429)"
        else:
            message = (
                f"{source} rate limited the request (HTTP 429); "
                f"retry after {retry_after_seconds:g}s"
            )
        super().__init__(message, source=source, status_code=429, detail=detail)
        self.retry_after_seconds = retry_after_seconds


class QuotaExceededError(ResearchConnectorError):
    """The plan's quota or billing is exhausted. Retrying now cannot help."""

    code = "quota_exceeded"


class InvalidRequestError(ResearchConnectorError):
    """The provider rejected the request itself (HTTP 400 or a local check)."""

    code = "invalid_request"


class UpstreamError(ResearchConnectorError):
    """Any other provider-side failure, including 5xx."""

    code = "upstream_error"


class MalformedResponseError(ResearchConnectorError):
    """The provider answered 200 with a body the connector cannot read."""

    code = "malformed_response"


class TransportError(ResearchConnectorError):
    """The request never got an HTTP response (DNS, connection, timeout)."""

    code = "transport_error"
