"""LLM Token & Cost Tracker (`core/gateway/cost_tracker.py` — Owner: خيري)."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime

# Fallback USD prices per 1M tokens: (input_per_1m, output_per_1m)
_FALLBACK_PRICING_PER_1M: dict[str, tuple[float, float]] = {
    "groq/openai/gpt-oss-120b": (0.15, 0.75),
    "cerebras/gpt-oss-120b": (0.25, 0.75),
    "openai/gpt-oss-120b": (0.15, 0.75),
    "gemini/gemini-2.5-flash": (0.15, 0.60),
    "gemini/gemini-2.5-flash-lite": (0.10, 0.40),
    "gemini/gemini-2.5-pro": (1.25, 10.00),
    "gemini/gemini-2.0-flash": (0.10, 0.40),
    "openai/gpt-4o-mini": (0.15, 0.60),
    "openai/gpt-4o": (2.50, 10.00),
    "anthropic/claude-3-5-haiku-latest": (0.80, 4.00),
    "anthropic/claude-3-5-sonnet-latest": (3.00, 15.00),
}


def estimate_cost_usd(
    *,
    model: str,
    prompt_tokens: int,
    completion_tokens: int,
) -> float:
    """Estimate USD cost for a single LLM call via LiteLLM pricing with static fallback."""
    if prompt_tokens <= 0 and completion_tokens <= 0:
        return 0.0

    try:
        import litellm

        cost = litellm.cost_per_token(
            model=model,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
        )
        if isinstance(cost, tuple) and len(cost) == 2:
            return round(float(cost[0]) + float(cost[1]), 8)
    except Exception:
        pass

    normalized = model.lower()
    for key, (in_rate, out_rate) in _FALLBACK_PRICING_PER_1M.items():
        if normalized == key or normalized.endswith(key.split("/")[-1]):
            return round(
                (prompt_tokens * in_rate + completion_tokens * out_rate) / 1_000_000.0,
                8,
            )
    return 0.0


@dataclass(frozen=True)
class LLMCallMetric:
    """Recorded usage and cost for a single LLM gateway call."""

    model: str
    prompt_tokens: int
    completion_tokens: int
    estimated_cost_usd: float
    latency_ms: float
    fallback_used: bool = False
    cached_tokens: int = 0
    reasoning_tokens: int = 0
    recorded_at: datetime = field(default_factory=lambda: datetime.now(UTC))


class CostTracker:
    """In-memory session/request cost aggregator (hookable into Langfuse/DB)."""

    def __init__(
        self,
        on_record: Callable[[LLMCallMetric], None] | None = None,
    ) -> None:
        self._records: list[LLMCallMetric] = []
        self._on_record = on_record

    def record(self, metric: LLMCallMetric) -> None:
        self._records.append(metric)
        if self._on_record is not None:
            self._on_record(metric)

    @property
    def total_cost_usd(self) -> float:
        return round(sum(r.estimated_cost_usd for r in self._records), 6)

    @property
    def total_tokens(self) -> int:
        return sum(r.prompt_tokens + r.completion_tokens for r in self._records)

    @property
    def total_cached_tokens(self) -> int:
        return sum(r.cached_tokens for r in self._records)

    @property
    def total_reasoning_tokens(self) -> int:
        return sum(r.reasoning_tokens for r in self._records)

    @property
    def total_latency_ms(self) -> float:
        return round(sum(r.latency_ms for r in self._records), 2)

    @property
    def fallback_count(self) -> int:
        return sum(1 for r in self._records if r.fallback_used)

    @property
    def records(self) -> list[LLMCallMetric]:
        return list(self._records)
