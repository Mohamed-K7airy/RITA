"""Multi-LLM Provider Gateway (`core/gateway/client.py` — Owner: خيري).

Implements `LLMGatewayProtocol` from `core/contracts/protocols.py` using LiteLLM
with multi-provider fallback, `CostTracker`, and mandatory pre-call `pii_filter`.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, TypeVar
from uuid import uuid4

from pydantic import BaseModel

from core.contracts.agent import LLMStreamChunk, LLMToolResponse, ReasoningEffort, ToolCallSpec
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

    @classmethod
    def for_agent_from_env(cls) -> GatewayConfig:
        """Build `GatewayConfig` tailored for the autonomous tool-calling Rita Agent.

        Defaults to `groq/openai/gpt-oss-120b` (fast TTFT + automatic prompt caching)
        with fallback chain across Cerebras, Gemini, and OpenAI.
        """
        primary = os.getenv("RITA_AGENT_LLM", "groq/openai/gpt-oss-120b").strip()
        raw_fallbacks = os.getenv(
            "RITA_AGENT_FALLBACK_LLMS",
            "cerebras/gpt-oss-120b,gemini/gemini-2.5-flash,openai/gpt-4o-mini",
        )
        fallbacks = [m.strip() for m in raw_fallbacks.split(",") if m.strip()]
        temperature = float(os.getenv("RITA_AGENT_TEMPERATURE", "0.2"))
        timeout_seconds = float(os.getenv("RITA_AGENT_TIMEOUT", "45.0"))
        raw_max_tokens = os.getenv("RITA_AGENT_MAX_TOKENS", "").strip()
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
    prompt_tok, completion_tok, _, _ = _extract_usage_detailed(obj)
    return prompt_tok, completion_tok


def _extract_usage_detailed(obj: Any) -> tuple[int, int, int, int]:
    """Return `(prompt_tokens, completion_tokens, cached_tokens, reasoning_tokens)`."""
    usage = getattr(obj, "usage", None)
    if usage is None and isinstance(obj, dict):
        usage = obj.get("usage")
    if usage is None:
        return 0, 0, 0, 0

    def _get(container: Any, key: str) -> Any:
        if container is None:
            return None
        if isinstance(container, dict):
            return container.get(key)
        return getattr(container, key, None)

    prompt_tok = int(_get(usage, "prompt_tokens") or 0)
    completion_tok = int(_get(usage, "completion_tokens") or 0)
    p_details = _get(usage, "prompt_tokens_details")
    c_details = _get(usage, "completion_tokens_details")
    cached_tok = int(_get(p_details, "cached_tokens") or _get(usage, "cached_tokens") or 0)
    reasoning_tok = int(
        _get(c_details, "reasoning_tokens") or _get(usage, "reasoning_tokens") or 0
    )
    return prompt_tok, completion_tok, cached_tok, reasoning_tok


def _parse_tool_arguments(raw_args: Any) -> dict[str, Any]:
    if isinstance(raw_args, dict):
        return raw_args
    if not raw_args:
        return {}
    try:
        parsed = json.loads(str(raw_args))
        return parsed if isinstance(parsed, dict) else {"_value": parsed}
    except Exception:
        return {"_raw_arguments": str(raw_args), "_parse_error": True}


def _extract_tool_response_fields(
    response: Any,
) -> tuple[str, list[ToolCallSpec], str | None, str | None]:
    choices = getattr(response, "choices", None)
    if choices is None and isinstance(response, dict):
        choices = response.get("choices")
    if not choices:
        raise ValueError("LLM response contained no choices.")
    first = choices[0]
    finish_reason = (
        first.get("finish_reason")
        if isinstance(first, dict)
        else getattr(first, "finish_reason", None)
    )
    message = first.get("message") if isinstance(first, dict) else getattr(first, "message", None)
    if message is None:
        raise ValueError("LLM response choice contained no message.")

    def _mget(obj: Any, key: str) -> Any:
        return obj.get(key) if isinstance(obj, dict) else getattr(obj, key, None)

    raw_content = _mget(message, "content")
    content = str(raw_content) if raw_content is not None else ""
    reasoning_content = _mget(message, "reasoning_content") or _mget(message, "reasoning")
    raw_tcs = _mget(message, "tool_calls") or []
    tool_calls: list[ToolCallSpec] = []
    for tc in raw_tcs:
        tc_id = str(_mget(tc, "id") or f"call_{uuid4().hex[:8]}")
        fn = _mget(tc, "function")
        fn_name = str(_mget(fn, "name") or _mget(tc, "name") or "")
        fn_args = _mget(fn, "arguments") if fn is not None else _mget(tc, "arguments")
        if fn_name:
            tool_calls.append(
                ToolCallSpec(
                    id=tc_id,
                    name=fn_name,
                    arguments=_parse_tool_arguments(fn_args),
                )
            )
    return (
        content,
        tool_calls,
        str(reasoning_content) if reasoning_content is not None else None,
        str(finish_reason) if finish_reason is not None else None,
    )


def _extract_stream_tool_delta(
    chunk: Any,
) -> tuple[str, list[dict[str, Any]], str | None]:
    """Extract `(text_delta, raw_tool_call_deltas, finish_reason)` from a stream chunk."""
    choices = getattr(chunk, "choices", None)
    if choices is None and isinstance(chunk, dict):
        choices = chunk.get("choices")
    if not choices:
        return "", [], None
    first = choices[0]
    finish_reason = (
        first.get("finish_reason")
        if isinstance(first, dict)
        else getattr(first, "finish_reason", None)
    )
    delta = first.get("delta") if isinstance(first, dict) else getattr(first, "delta", None)
    if delta is None:
        return "", [], str(finish_reason) if finish_reason else None

    def _dget(obj: Any, key: str) -> Any:
        return obj.get(key) if isinstance(obj, dict) else getattr(obj, key, None)

    content = _dget(delta, "content")
    text_delta = str(content) if content else ""
    raw_tcs = _dget(delta, "tool_calls") or []
    tc_deltas: list[dict[str, Any]] = []
    for item in raw_tcs:
        fn = _dget(item, "function")
        tc_deltas.append(
            {
                "index": int(_dget(item, "index") or 0),
                "id": _dget(item, "id"),
                "name": _dget(fn, "name") if fn is not None else _dget(item, "name"),
                "arguments": (
                    _dget(fn, "arguments") if fn is not None else _dget(item, "arguments")
                ),
            }
        )
    return text_delta, tc_deltas, str(finish_reason) if finish_reason else None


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
        cached_tokens: int = 0,
        reasoning_tokens: int = 0,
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
                cached_tokens=cached_tokens,
                reasoning_tokens=reasoning_tokens,
            )
        )

    def _sanitize_messages(self, messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Scrub PII from every outbound message content while preserving tool payloads."""
        sanitized: list[dict[str, Any]] = []
        for msg in messages:
            cloned = dict(msg)
            content = cloned.get("content")
            if isinstance(content, str) and content:
                cloned["content"] = self.scrub_pii(content)
            sanitized.append(cloned)
        return sanitized

    def _tool_call_kwargs(
        self,
        *,
        model: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None,
        reasoning_effort: ReasoningEffort,
        max_tokens: int | None,
    ) -> dict[str, Any]:
        kwargs = self._base_kwargs(model, messages)
        if max_tokens is not None:
            kwargs["max_tokens"] = max_tokens
        if tools:
            kwargs["tools"] = tools
            kwargs["tool_choice"] = "auto"
        # Pass reasoning_effort for reasoning-capable models (`gpt-oss-120b`, `o*`, `gemini-2.5`)
        low_model = model.lower()
        if any(
            token in low_model
            for token in ("gpt-oss", "o1", "o3", "o4", "gemini-2.5", "deepseek-r1", "claude-3-7")
        ):
            kwargs["reasoning_effort"] = reasoning_effort
        if "cerebras/" in low_model:
            kwargs["extra_headers"] = {"X-Cerebras-3rd-Party-Integration": "litellm"}
        return kwargs

    async def chat_with_tools(
        self,
        *,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        reasoning_effort: ReasoningEffort = "medium",
        max_tokens: int | None = None,
        locale: Locale = Locale.EN,
    ) -> LLMToolResponse:
        """Execute a native tool-calling completion with provider fallback & cost tracking."""
        _ = locale
        safe_messages = self._sanitize_messages(messages)
        errors: dict[str, str] = {}

        for idx, model in enumerate(self.config.model_chain):
            started = time.perf_counter()
            try:
                kwargs = self._tool_call_kwargs(
                    model=model,
                    messages=safe_messages,
                    tools=tools,
                    reasoning_effort=reasoning_effort,
                    max_tokens=max_tokens,
                )
                response = await self._acompletion(**kwargs)
                content, tool_calls, reasoning_content, finish_reason = (
                    _extract_tool_response_fields(response)
                )
                p_tok, c_tok, cached_tok, reason_tok = _extract_usage_detailed(response)
                latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
                self._record_call(
                    model=model,
                    prompt_tokens=p_tok,
                    completion_tokens=c_tok,
                    started_at=started,
                    fallback_used=(idx > 0),
                    cached_tokens=cached_tok,
                    reasoning_tokens=reason_tok,
                )
                return LLMToolResponse(
                    content=content,
                    tool_calls=tool_calls,
                    reasoning_content=reasoning_content,
                    finish_reason=finish_reason,
                    model=model,
                    prompt_tokens=p_tok,
                    completion_tokens=c_tok,
                    cached_tokens=cached_tok,
                    reasoning_tokens=reason_tok,
                    latency_ms=latency_ms,
                )
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                errors[model] = f"{type(exc).__name__}: {exc}"
                logger.warning(
                    "LLM tool call failed on model=%s (%d/%d): %s",
                    model,
                    idx + 1,
                    len(self.config.model_chain),
                    errors[model],
                )

        raise GatewayExecutionError("All LLM providers failed for chat_with_tools.", errors=errors)

    async def stream_chat_with_tools(
        self,
        *,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        reasoning_effort: ReasoningEffort = "medium",
        max_tokens: int | None = None,
        locale: Locale = Locale.EN,
    ) -> AsyncIterator[LLMStreamChunk]:
        """Stream text deltas while accumulating tool-call fragments into the final chunk."""
        _ = locale
        safe_messages = self._sanitize_messages(messages)
        errors: dict[str, str] = {}

        for idx, model in enumerate(self.config.model_chain):
            started = time.perf_counter()
            yielded_any = False
            recorded = False
            p_tok = c_tok = cached_tok = reason_tok = 0
            text_parts: list[str] = []
            tc_acc: dict[int, dict[str, str]] = {}
            finish_reason: str | None = None

            try:
                kwargs = self._tool_call_kwargs(
                    model=model,
                    messages=safe_messages,
                    tools=tools,
                    reasoning_effort=reasoning_effort,
                    max_tokens=max_tokens,
                )
                kwargs["stream"] = True
                kwargs["stream_options"] = {"include_usage": True}
                response_stream = await self._acompletion(**kwargs)

                async for chunk in response_stream:
                    up, uc, ucache, ureason = _extract_usage_detailed(chunk)
                    if up or uc or ucache or ureason:
                        p_tok, c_tok, cached_tok, reason_tok = up, uc, ucache, ureason
                    delta, tc_deltas, f_reason = _extract_stream_tool_delta(chunk)
                    if f_reason:
                        finish_reason = f_reason
                    for td in tc_deltas:
                        slot = tc_acc.setdefault(
                            td["index"], {"id": "", "name": "", "arguments": ""}
                        )
                        if td.get("id"):
                            slot["id"] = str(td["id"])
                        if td.get("name"):
                            slot["name"] += str(td["name"])
                        if td.get("arguments"):
                            slot["arguments"] += str(td["arguments"])
                    if delta:
                        yielded_any = True
                        text_parts.append(delta)
                        yield LLMStreamChunk(delta=delta, done=False)

                tool_calls = [
                    ToolCallSpec(
                        id=slot["id"] or f"call_{uuid4().hex[:8]}",
                        name=slot["name"],
                        arguments=_parse_tool_arguments(slot["arguments"]),
                    )
                    for _, slot in sorted(tc_acc.items())
                    if slot["name"]
                ]
                latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
                self._record_call(
                    model=model,
                    prompt_tokens=p_tok,
                    completion_tokens=c_tok,
                    started_at=started,
                    fallback_used=(idx > 0),
                    cached_tokens=cached_tok,
                    reasoning_tokens=reason_tok,
                )
                recorded = True
                yield LLMStreamChunk(
                    delta="",
                    done=True,
                    response=LLMToolResponse(
                        content="".join(text_parts),
                        tool_calls=tool_calls,
                        finish_reason=finish_reason,
                        model=model,
                        prompt_tokens=p_tok,
                        completion_tokens=c_tok,
                        cached_tokens=cached_tok,
                        reasoning_tokens=reason_tok,
                        latency_ms=latency_ms,
                    ),
                )
                return
            except (asyncio.CancelledError, GeneratorExit):
                if not recorded:
                    self._record_call(
                        model=model,
                        prompt_tokens=p_tok,
                        completion_tokens=c_tok,
                        started_at=started,
                        fallback_used=(idx > 0),
                        cached_tokens=cached_tok,
                        reasoning_tokens=reason_tok,
                    )
                    recorded = True
                raise
            except Exception as exc:
                errors[model] = f"{type(exc).__name__}: {exc}"
                if yielded_any:
                    if not recorded:
                        self._record_call(
                            model=model,
                            prompt_tokens=p_tok,
                            completion_tokens=c_tok,
                            started_at=started,
                            fallback_used=(idx > 0),
                            cached_tokens=cached_tok,
                            reasoning_tokens=reason_tok,
                        )
                        recorded = True
                    raise GatewayExecutionError(
                        f"Tool stream interrupted mid-flight on model={model}: {exc}",
                        errors=errors,
                    ) from exc
                logger.warning(
                    "LLM tool stream failed before first token on model=%s (%d/%d): %s",
                    model,
                    idx + 1,
                    len(self.config.model_chain),
                    errors[model],
                )

        raise GatewayExecutionError(
            "All LLM providers failed to start stream_chat_with_tools.", errors=errors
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
