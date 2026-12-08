"""LLM Token & Cost Tracker (`core/gateway/cost_tracker.py` — Owner: خيري)."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime


@dataclass(frozen=True)
class LLMCallMetric:
    """Recorded usage and cost for a single LLM gateway call."""

    model: str
    prompt_tokens: int
    completion_tokens: int
    estimated_cost_usd: float
    latency_ms: float
    fallback_used: bool = False
    recorded_at: datetime = field(default_factory=lambda: datetime.now(UTC))


class CostTracker:
    """In-memory session/request cost aggregator (hookable into Langfuse/DB)."""

    def __init__(self) -> None:
        self._records: list[LLMCallMetric] = []

    def record(self, metric: LLMCallMetric) -> None:
        self._records.append(metric)

    @property
    def total_cost_usd(self) -> float:
        return round(sum(r.estimated_cost_usd for r in self._records), 6)

    @property
    def total_tokens(self) -> int:
        return sum(r.prompt_tokens + r.completion_tokens for r in self._records)

    @property
    def records(self) -> list[LLMCallMetric]:
        return list(self._records)
