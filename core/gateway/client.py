"""Multi-LLM Provider Gateway (`core/gateway/client.py` — Owner: خيري).

Implements `LLMGatewayProtocol` from `core/contracts/protocols.py` using LiteLLM
with multi-provider fallback, `CostTracker`, and mandatory pre-call `pii_filter`.
"""

from __future__ import annotations

import asyncio
import logging
import os
import re
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, TypeVar

from pydantic import BaseModel

from core.contracts.common import Locale
from core.gateway.cost_tracker import CostTracker, LLMCallMetric, estimate_cost_usd
from core.gateway.pii_filter import scrub_pii

logger = logging.getLogger(__name__)

TModel = TypeVar("TModel", bound=BaseModel)

_JSON_FENCE_RE = re.compile(r"^\s*```(?:json)?\s*(.*?)\s*```\s*$", re.DOTALL | re.IGNORECASE)


class GatewayExecutionError(RuntimeError):
    """Raised when every configured LLM provider fails (or a stream breaks mid-flight)."""

    def __init__(self, message: str, errors: dict[str, str] | None = None) -> None:
        super().__init__(message)
        self.errors: dict[str, str] = errors or {}


@dataclass
class GatewayConfig:
    """Provider routing & budget settings (populated from env/settings)."""

    primary_model: str = "gemini/gemini-2.5-flash"
    fallback_models: list[str] = field(default_factory=lambda: ["openai/gpt-4o-mini"])
    temperature: float = 0.2
    timeout_seconds: float = 30.0
    max_tokens: int | None = None

    @classmethod
    def from_env(cls) -> GatewayConfig:
        """Build `GatewayConfig` from environment variables with safe defaults."""
        primary = os.getenv("RITA_PRIMARY_LLM", "gemini/gemini-2.5-flash").strip()
        raw_fallbacks = os.getenv("RITA_FALLBACK_LLMS", "openai/gpt-4o-mini")
        fallbacks = [m.strip() for m in raw_fallbacks.split(",") if m.strip()]
        temperature = float(os.getenv("RITA_LLM_TEMPERATURE", "0.2"))
        timeout_seconds = float(os.getenv("RITA_LLM_TIMEOUT", "30.0"))
        raw_max_tokens = os.getenv("RITA_LLM_MAX_TOKENS", "").strip()
        max_tokens = int(raw_max_tokens) if raw_max_tokens else None
        return cls(
            primary_model=primary,
            fallback_models=fallbacks,
            temperature=temperature,
            timeout_seconds=timeout_seconds,
            max_tokens=max_tokens,
        )

    @property
    def model_chain(self) -> list[str]:
        """Deduplicated ordered list of `[primary_model, *fallback_models]`."""
        seen: set[str] = set()
        chain: list[str] = []
        for model in [self.primary_model, *self.fallback_models]:
            if model and model not in seen:
                seen.add(model)
                chain.append(model)
        return chain


def _strip_json_fences(raw: str) -> str:
    match = _JSON_FENCE_RE.match(raw)
    return match.group(1).strip() if match else raw.strip()


def _extract_usage(obj: Any) -> tuple[int, int]:
    usage = getattr(obj, "usage", None)
    if usage is None and isinstance(obj, dict):
        usage = obj.get("usage")
    if usage is None:
        return 0, 0
    if isinstance(usage, dict):
        return int(usage.get("prompt_tokens") or 0), int(usage.get("completion_tokens") or 0)
    return (
        int(getattr(usage, "prompt_tokens", 0) or 0),
        int(getattr(usage, "completion_tokens", 0) or 0),
    )


def _extract_message_content(response: Any) -> Any:
    choices = getattr(response, "choices", None)
    if choices is None and isinstance(response, dict):
        choices = response.get("choices")
    if not choices:
        raise ValueError("LLM response contained no choices.")
    first = choices[0]
    message = first.get("message") if isinstance(first, dict) else getattr(first, "message", None)
    if message is None:
        raise ValueError("LLM response choice contained no message.")
    content = (
        message.get("content") if isinstance(message, dict) else getattr(message, "content", None)
    )
    if content is None:
        raise ValueError("LLM response message content is None.")
    return content


def _extract_stream_delta(chunk: Any) -> str:
    choices = getattr(chunk, "choices", None)
    if choices is None and isinstance(chunk, dict):
        choices = chunk.get("choices")
    if not choices:
        return ""
    first = choices[0]
    delta = first.get("delta") if isinstance(first, dict) else getattr(first, "delta", None)
    if delta is None:
        return ""
    content = delta.get("content") if isinstance(delta, dict) else getattr(delta, "content", None)
    return str(content) if content else ""


async def _default_acompletion(**kwargs: Any) -> Any:
    import litellm

    return await litellm.acompletion(**kwargs)


class LiteLLMGateway:
    """Production LLM Gateway implementing `LLMGatewayProtocol`."""

    def __init__(
        self,
        config: GatewayConfig | None = None,
        cost_tracker: CostTracker | None = None,
        acompletion_fn: Callable[..., Awaitable[Any]] | None = None,
    ) -> None:
        self.config = config or GatewayConfig()
        self.cost_tracker = cost_tracker or CostTracker()
        self._acompletion = acompletion_fn or _default_acompletion

    def scrub_pii(self, text: str) -> str:
        return scrub_pii(text)

    def _build_messages(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        locale: Locale,
    ) -> list[dict[str, str]]:
        # Principle #7: ALWAYS scrub user text before leaving Rita's backend.
        safe_user = self.scrub_pii(user_prompt)
        safe_system = self.scrub_pii(system_prompt)
        locale_hint = (
            f"{safe_system}\n[Active locale: {locale.value}]"
            if safe_system
            else f"[{locale.value}]"
        )
        return [
            {"role": "system", "content": locale_hint},
            {"role": "user", "content": safe_user},
        ]

    def _base_kwargs(self, model: str, messages: list[dict[str, str]]) -> dict[str, Any]:
        kwargs: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "temperature": self.config.temperature,
            "timeout": self.config.timeout_seconds,
        }
        if self.config.max_tokens is not None:
            kwargs["max_tokens"] = self.config.max_tokens
        return kwargs

    def _record_call(
        self,
        *,
        model: str,
        prompt_tokens: int,
        completion_tokens: int,
        started_at: float,
        fallback_used: bool,
    ) -> None:
        latency_ms = round((time.perf_counter() - started_at) * 1000.0, 2)
        cost = estimate_cost_usd(
            model=model,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
        )
        self.cost_tracker.record(
            LLMCallMetric(
                model=model,
                prompt_tokens=prompt_tokens,
                completion_tokens=completion_tokens,
                estimated_cost_usd=cost,
                latency_ms=latency_ms,
                fallback_used=fallback_used,
            )
        )

    async def complete_structured(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        response_model: type[TModel],
        locale: Locale = Locale.EN,
    ) -> TModel:
        """Return a strictly validated Pydantic model with automatic provider fallback."""
        messages = self._build_messages(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            locale=locale,
        )
        errors: dict[str, str] = {}

        for idx, model in enumerate(self.config.model_chain):
            started = time.perf_counter()
            try:
                kwargs = self._base_kwargs(model, messages)
                kwargs["response_format"] = response_model
                response = await self._acompletion(**kwargs)
                raw_content = _extract_message_content(response)

                if isinstance(raw_content, response_model):
                    parsed = raw_content
                elif isinstance(raw_content, dict):
                    parsed = response_model.model_validate(raw_content)
                else:
                    cleaned_json = _strip_json_fences(str(raw_content))
                    parsed = response_model.model_validate_json(cleaned_json)

                prompt_tokens, completion_tokens = _extract_usage(response)
                self._record_call(
                    model=model,
                    prompt_tokens=prompt_tokens,
                    completion_tokens=completion_tokens,
                    started_at=started,
                    fallback_used=(idx > 0),
                )
                return parsed
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                errors[model] = f"{type(exc).__name__}: {exc}"
                logger.warning(
                    "LLM structured call failed on model=%s (attempt %d/%d): %s",
                    model,
                    idx + 1,
                    len(self.config.model_chain),
                    errors[model],
                )

        raise GatewayExecutionError(
            f"All LLM providers failed for structured completion ({response_model.__name__}).",
            errors=errors,
        )

    async def stream_text(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        locale: Locale = Locale.EN,
    ) -> AsyncIterator[str]:
        """Stream text deltas asynchronously with pre-first-chunk fallback & cancellation safety."""
        messages = self._build_messages(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            locale=locale,
        )
        errors: dict[str, str] = {}

        for idx, model in enumerate(self.config.model_chain):
            started = time.perf_counter()
            yielded_any = False
            recorded = False
            prompt_tokens = 0
            completion_tokens = 0

            try:
                kwargs = self._base_kwargs(model, messages)
                kwargs["stream"] = True
                kwargs["stream_options"] = {"include_usage": True}
                response_stream = await self._acompletion(**kwargs)

                async for chunk in response_stream:
                    p_tok, c_tok = _extract_usage(chunk)
                    if p_tok or c_tok:
                        prompt_tokens, completion_tokens = p_tok, c_tok
                    delta = _extract_stream_delta(chunk)
                    if delta:
                        yielded_any = True
                        yield delta

                self._record_call(
                    model=model,
                    prompt_tokens=prompt_tokens,
                    completion_tokens=completion_tokens,
                    started_at=started,
                    fallback_used=(idx > 0),
                )
                recorded = True
                return
            except (asyncio.CancelledError, GeneratorExit):
                if not recorded:
                    self._record_call(
                        model=model,
                        prompt_tokens=prompt_tokens,
                        completion_tokens=completion_tokens,
                        started_at=started,
                        fallback_used=(idx > 0),
                    )
                    recorded = True
                raise
            except Exception as exc:
                errors[model] = f"{type(exc).__name__}: {exc}"
                if yielded_any:
                    if not recorded:
                        self._record_call(
                            model=model,
                            prompt_tokens=prompt_tokens,
                            completion_tokens=completion_tokens,
                            started_at=started,
                            fallback_used=(idx > 0),
                        )
                        recorded = True
                    raise GatewayExecutionError(
                        f"Stream interrupted mid-flight on model={model}: {exc}",
                        errors=errors,
                    ) from exc
                logger.warning(
                    "LLM stream failed before first token on model=%s (%d/%d): %s",
                    model,
                    idx + 1,
                    len(self.config.model_chain),
                    errors[model],
                )

        raise GatewayExecutionError("All LLM providers failed to start streaming.", errors=errors)
