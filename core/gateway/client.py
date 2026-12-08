"""Multi-LLM Provider Gateway (`core/gateway/client.py` — Owner: خيري).

Implements `LLMGatewayProtocol` from `core/contracts/protocols.py` using LiteLLM
with multi-provider fallback, `CostTracker`, and mandatory pre-call `pii_filter`.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import TypeVar

from pydantic import BaseModel

from core.contracts.common import Locale
from core.gateway.cost_tracker import CostTracker
from core.gateway.pii_filter import scrub_pii

TModel = TypeVar("TModel", bound=BaseModel)


@dataclass
class GatewayConfig:
    """Provider routing & budget settings (populated from env/settings)."""

    primary_model: str = "gemini/gemini-2.5-flash"
    fallback_models: list[str] = field(default_factory=lambda: ["openai/gpt-4o-mini"])
    temperature: float = 0.2
    timeout_seconds: float = 30.0


class LiteLLMGateway:
    """Production LLM Gateway implementing `LLMGatewayProtocol`.

    TODO (خيري):
        1. Implement `complete_structured` via `litellm.acompletion(...)` with
           `response_format=response_model` and fallback across `config.fallback_models`.
        2. Implement `stream_text` via `litellm.acompletion(..., stream=True)` yielding
           clean text deltas with cancellation safety.
        3. Record every call via `self.cost_tracker.record(LLMCallMetric(...))`.
        4. ALWAYS run `self.scrub_pii(...)` before dispatching any user text externally.
    """

    def __init__(
        self,
        config: GatewayConfig | None = None,
        cost_tracker: CostTracker | None = None,
    ) -> None:
        self.config = config or GatewayConfig()
        self.cost_tracker = cost_tracker or CostTracker()

    def scrub_pii(self, text: str) -> str:
        return scrub_pii(text)

    async def complete_structured(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        response_model: type[TModel],
        locale: Locale = Locale.EN,
    ) -> TModel:
        _ = (system_prompt, self.scrub_pii(user_prompt), response_model, locale)
        raise NotImplementedError(
            "TODO (خيري): wire LiteLLM structured output with fallback & CostTracker."
        )

    async def stream_text(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        locale: Locale = Locale.EN,
    ) -> AsyncIterator[str]:
        _ = (system_prompt, self.scrub_pii(user_prompt), locale)
        raise NotImplementedError(
            "TODO (خيري): wire LiteLLM async token streaming with fallback & CostTracker."
        )
        yield ""  # pragma: no cover
