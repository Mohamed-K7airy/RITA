"""Researcher Agent contracts (`core/contracts/research.py`).

Owner of implementation (`core/research`): جشوا.
Enforces strict research discipline:
  - Every finding MUST carry a valid source URL and explicit date.
  - Strictly 3 to 5 unique sources per ResearchBundle.
  - Explicit token budget cap & per-niche cache TTL.
  - Background-only execution (NEVER blocks interactive chat turns).
"""

from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Literal
from uuid import uuid4

from pydantic import BaseModel, Field, field_validator, model_validator

from core.contracts.common import FactUnit, ProvenanceType


def _new_bundle_id() -> str:
    return f"rsb_{uuid4().hex[:8]}"


class ResearchFinding(BaseModel):
    """Single sourced market/niche finding produced by the background Researcher Agent."""

    claim: str = Field(min_length=1)
    value: float | int | str | None = None
    unit: FactUnit | None = None
    source_url: str = Field(min_length=8)
    source_title: str = Field(min_length=1)
    source_date: date
    provenance_type: ProvenanceType = ProvenanceType.SOURCED

    @field_validator("source_url")
    @classmethod
    def _validate_http_url(cls, v: str) -> str:
        if not (v.startswith("https://") or v.startswith("http://")):
            raise ValueError(f"source_url must start with http:// or https://, got '{v}'.")
        return v


class ResearchRequest(BaseModel):
    """Background job request for the Researcher Agent."""

    niche: str = Field(min_length=1)
    market: str = Field(default="EG", min_length=2)
    query_topics: list[str] = Field(min_length=1)
    min_sources: int = Field(default=3, ge=3, le=5)
    max_sources: int = Field(default=5, ge=3, le=5)
    token_budget: int = Field(default=8000, ge=1000, le=32000)
    background_only: Literal[True] = True

    @model_validator(mode="after")
    def _validate_source_bounds(self) -> ResearchRequest:
        if self.min_sources > self.max_sources:
            raise ValueError("min_sources cannot exceed max_sources.")
        return self


class ResearchBundle(BaseModel):
    """Cached, provenance-backed research bundle consumed read-only by the Orchestrator."""

    bundle_id: str = Field(default_factory=_new_bundle_id)
    niche: str = Field(min_length=1)
    market: str = Field(default="EG", min_length=2)
    generated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    expires_at: datetime
    findings: list[ResearchFinding] = Field(min_length=1)
    sources_used: int = Field(ge=3, le=5)
    tokens_used: int = Field(ge=0)
    token_budget: int = Field(gt=0)

    @model_validator(mode="after")
    def _validate_bundle_limits(self) -> ResearchBundle:
        if self.tokens_used > self.token_budget:
            raise ValueError(
                f"ResearchBundle exceeded token_budget ({self.tokens_used} > {self.token_budget})."
            )
        unique_urls = {f.source_url for f in self.findings}
        if not (3 <= len(unique_urls) <= 5):
            raise ValueError(
                f"ResearchBundle must cite 3 to 5 unique sources, got {len(unique_urls)}."
            )
        if self.sources_used != len(unique_urls):
            raise ValueError(
                f"sources_used ({self.sources_used}) must equal unique finding URLs "
                f"({len(unique_urls)})."
            )
        if self.expires_at <= self.generated_at:
            raise ValueError("expires_at must be strictly after generated_at.")
        return self

    def is_fresh(self, now: datetime | None = None) -> bool:
        """Check whether this cached niche bundle is still valid."""
        current = now or datetime.now(UTC)
        return current < self.expires_at

    def verified_number_pool(self) -> dict[str, float]:
        """Expose sourced numeric values for `core/trust` verification."""
        pool: dict[str, float] = {}
        for idx, finding in enumerate(self.findings):
            if isinstance(finding.value, (int, float)):
                val = float(finding.value)
                pool[f"sourced:{self.niche}:{idx}"] = val
                if finding.unit == FactUnit.RATIO:
                    pool[f"sourced:{self.niche}:{idx}_pct"] = round(val * 100.0, 6)
        return pool
