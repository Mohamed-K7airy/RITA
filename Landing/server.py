"""RITA Live Presentation Server (`Landing/server.py`).

Serves the Neobrutalist 3D Landing Page on http://127.0.0.1:8765 AND connects it
directly to Rita's REAL 7-Agent Multi-Agent Orchestrator + Deterministic SciPy HiGHS
Game-Theory Engine (Stackelberg, Backward Induction, Nash, LP Minimax) on the same
origin (zero CORS issues, zero external DB required, zero litellm dependency required).

Run:
    .venv\\Scripts\\python.exe Landing\\server.py
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import sys
import time
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

# Ensure repo root is importable
REPO_ROOT = Path(__file__).resolve().parents[1]
LANDING_DIR = Path(__file__).resolve().parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from dotenv import load_dotenv

load_dotenv(REPO_ROOT / ".env", override=False)

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
import uvicorn

from core.contracts.agent import (
    LLMStreamChunk,
    LLMToolResponse,
    ReasoningEffort,
    ToolCallSpec,
)
from core.contracts.common import Currency, FactUnit, Locale, ProvenanceType
from core.contracts.facts import (
    FACT_KEY_REGISTRY,
    BusinessProfileSnapshot,
    CanonicalFactKey,
    Fact,
)
from core.contracts.game_theory import (
    CompetitivePricingRequest,
    MultiFollowerStackelbergRequest,
)
from core.game_theory import (
    GameTheoryModelError,
    solve_competitive_pricing,
    solve_multi_follower_stackelberg,
)
from core.gateway import GatewayExecutionError
from core.orchestrator.factory import (
    build_multi_agent_orchestrator,
    build_offline_orchestrator,
)
from core.orchestrator.multi_agent import AgentRole

_RETRY_AFTER_RE = re.compile(r"try again in\s+([0-9]+(?:\.[0-9]+)?)(ms|s)", re.I)


def _relax_schema_node(node: Any) -> Any:
    """Move strict JSON-schema enums into descriptions so Groq doesn't abort with HTTP 400
    before Rita's own Python tool validator can handle/guide the agent."""
    if isinstance(node, list):
        return [_relax_schema_node(item) for item in node]
    if not isinstance(node, dict):
        return node
    out: dict[str, Any] = {}
    enum_vals = node.get("enum")
    for k, v in node.items():
        if k in {"enum", "additionalProperties"}:
            continue
        out[k] = _relax_schema_node(v)
    if enum_vals:
        hint = "Allowed values: " + ", ".join(str(x) for x in enum_vals[:20])
        desc = str(out.get("description") or "").strip()
        out["description"] = f"{desc} ({hint})".strip() if desc else hint
    return out


def _relax_groq_tools(tools: list[dict[str, Any]] | None) -> list[dict[str, Any]] | None:
    if not tools:
        return tools
    relaxed: list[dict[str, Any]] = []
    for t in tools:
        t_copy = json.loads(json.dumps(t))
        fn = t_copy.get("function")
        if isinstance(fn, dict) and isinstance(fn.get("parameters"), dict):
            fn["parameters"] = _relax_schema_node(fn["parameters"])
        relaxed.append(t_copy)
    return relaxed


class DirectGroqAgentLLM:
    """Lightweight, zero-bloat `AgentLLMProtocol` calling Groq + Gemini OpenAI-compatible APIs via httpx."""

    def __init__(
        self,
        api_key: str,
        models: list[str] | None = None,
        gemini_api_key: str | None = None,
        gemini_models: list[str] | None = None,
    ) -> None:
        self.api_key = api_key.strip()
        self.gemini_api_key = (
            gemini_api_key
            if gemini_api_key is not None
            else os.getenv("GEMINI_API_KEY", "").strip()
        )
        raw_env_model = os.getenv("RITA_AGENT_LLM", "groq/openai/gpt-oss-120b").strip()
        primary = raw_env_model.removeprefix("groq/")
        base_models = models or [
            primary,
            "openai/gpt-oss-20b",
            "qwen/qwen3.8-27b",
        ]
        # Build provider/model chain: if GEMINI_API_KEY is present, prioritize high-quota Gemini 3.1/Flash
        # models (250k TPM!) with automatic thought_signature handling + Groq fallback pool.
        self._thought_signatures: dict[str, str] = {}
        chain: list[tuple[str, str]] = []
        if self.gemini_api_key:
            for gm in (
                gemini_models
                or [
                    "gemini-3.1-flash-lite",
                    "gemini-flash-latest",
                    "gemini-3.1-flash-lite-preview",
                ]
            ):
                chain.append(("gemini", gm))
        if self.api_key:
            seen: set[str] = set()
            for m in base_models:
                if m not in seen:
                    seen.add(m)
                    chain.append(("groq", m))
        self.provider_models = chain

    def _prepare_messages(
        self, messages: list[dict[str, Any]], provider: str
    ) -> list[dict[str, Any]]:
        if provider != "gemini":
            return messages
        prepared: list[dict[str, Any]] = []
        seen_non_system = False
        for msg in messages:
            role = msg.get("role")
            if role != "system":
                seen_non_system = True
            if role == "system" and seen_non_system:
                # Gemini moves all system messages to system_instruction, which leaves
                # trailing assistant turns unsupported (HTTP 400) and hides mid-turn
                # Critic/wrap-up instructions. Convert mid/trailing system messages to user.
                prepared.append(
                    {
                        "role": "user",
                        "content": f"[SYSTEM FEEDBACK]\n{msg.get('content', '')}",
                    }
                )
            elif role == "assistant" and msg.get("tool_calls"):
                msg_copy = dict(msg)
                patched_tcs: list[dict[str, Any]] = []
                for tc in msg["tool_calls"]:
                    tc_copy = dict(tc)
                    tc_id = str(tc_copy.get("id") or "")
                    sig = self._thought_signatures.get(
                        tc_id, "skip_thought_signature_validator"
                    )
                    tc_copy["extra_content"] = {"google": {"thought_signature": sig}}
                    patched_tcs.append(tc_copy)
                msg_copy["tool_calls"] = patched_tcs
                prepared.append(msg_copy)
            else:
                prepared.append(msg)
        if prepared and prepared[-1].get("role") == "assistant":
            prepared.append(
                {
                    "role": "user",
                    "content": "Please provide the final revised executive response now.",
                }
            )
        return prepared

    def scrub_pii(self, text: str) -> str:
        return text

    async def chat_with_tools(
        self,
        *,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        reasoning_effort: ReasoningEffort = "medium",
        max_tokens: int | None = None,
        locale: Locale = Locale.EN,
    ) -> LLMToolResponse:
        last_err: Exception | None = None
        safe_tools = _relax_groq_tools(tools)
        async with httpx.AsyncClient(timeout=45.0) as client:
            for provider, model_name in self.provider_models:
                t0 = time.perf_counter()
                if provider == "gemini":
                    endpoint = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
                    token = self.gemini_api_key
                else:
                    endpoint = "https://api.groq.com/openai/v1/chat/completions"
                    token = self.api_key

                req_messages = self._prepare_messages(messages, provider)
                payload: dict[str, Any] = {
                    "model": model_name,
                    "messages": req_messages,
                    "temperature": 0.2,
                }
                active_tools = tools if provider == "gemini" else safe_tools
                if active_tools:
                    payload["tools"] = active_tools
                    payload["tool_choice"] = "auto"
                if max_tokens:
                    payload["max_tokens"] = max_tokens

                try:
                    resp = await client.post(
                        endpoint,
                        headers={
                            "Authorization": f"Bearer {token}",
                            "Content-Type": "application/json",
                        },
                        json=payload,
                    )
                    if resp.status_code == 400 and safe_tools:
                        # Retry once without tools if provider rejected a tool call format
                        retry_payload = {
                            "model": model_name,
                            "messages": req_messages,
                            "temperature": 0.2,
                        }
                        if max_tokens:
                            retry_payload["max_tokens"] = max_tokens
                        resp_retry = await client.post(
                            endpoint,
                            headers={
                                "Authorization": f"Bearer {token}",
                                "Content-Type": "application/json",
                            },
                            json=retry_payload,
                        )
                        if resp_retry.status_code < 400:
                            resp = resp_retry

                    if resp.status_code == 429:
                        m = _RETRY_AFTER_RE.search(resp.text)
                        wait_s = 1.5
                        if m:
                            val = float(m.group(1))
                            wait_s = (val / 1000.0) if m.group(2).lower() == "ms" else val
                        if wait_s <= 4.5:
                            await asyncio.sleep(min(wait_s + 0.25, 4.8))
                            resp_again = await client.post(
                                endpoint,
                                headers={
                                    "Authorization": f"Bearer {token}",
                                    "Content-Type": "application/json",
                                },
                                json=payload,
                            )
                            if resp_again.status_code < 400:
                                resp = resp_again

                    if resp.status_code >= 400:
                        last_err = RuntimeError(
                            f"{provider} {model_name} HTTP {resp.status_code}: {resp.text[:260]}"
                        )
                        print(f"[DirectAgentLLM] {last_err}", flush=True)
                        continue

                    data = resp.json()
                    choice = data["choices"][0]
                    msg = choice.get("message") or {}
                    content = msg.get("content") or ""
                    raw_tcs = msg.get("tool_calls") or []
                    parsed_tcs: list[ToolCallSpec] = []
                    for tc in raw_tcs:
                        fn = tc.get("function") or {}
                        tc_id = str(tc.get("id") or f"call_{len(parsed_tcs) + 1}")
                        extra_sig = (
                            (tc.get("extra_content") or {})
                            .get("google", {})
                            .get("thought_signature")
                        )
                        if isinstance(extra_sig, str) and extra_sig:
                            self._thought_signatures[tc_id] = extra_sig
                        raw_args = fn.get("arguments") or "{}"
                        if isinstance(raw_args, str):
                            try:
                                args_dict = json.loads(raw_args)
                            except Exception:
                                args_dict = {}
                        elif isinstance(raw_args, dict):
                            args_dict = raw_args
                        else:
                            args_dict = {}
                        parsed_tcs.append(
                            ToolCallSpec(
                                id=tc_id,
                                name=str(fn.get("name") or ""),
                                arguments=args_dict,
                            )
                        )

                    usage = data.get("usage") or {}
                    latency_ms = (time.perf_counter() - t0) * 1000.0
                    return LLMToolResponse(
                        content=content,
                        tool_calls=parsed_tcs,
                        finish_reason=choice.get("finish_reason"),
                        model=f"{provider}/{model_name}",
                        prompt_tokens=int(usage.get("prompt_tokens") or 0),
                        completion_tokens=int(usage.get("completion_tokens") or 0),
                        latency_ms=latency_ms,
                    )
                except Exception as exc:
                    last_err = exc
                    print(f"[DirectAgentLLM] Exception on {provider}/{model_name}: {exc}", flush=True)
                    continue

        raise GatewayExecutionError(f"All LLM providers failed: {last_err}")

    async def stream_chat_with_tools(
        self,
        *,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        reasoning_effort: ReasoningEffort = "medium",
        max_tokens: int | None = None,
        locale: Locale = Locale.EN,
    ) -> AsyncIterator[LLMStreamChunk]:
        resp = await self.chat_with_tools(
            messages=messages,
            tools=tools,
            reasoning_effort=reasoning_effort,
            max_tokens=max_tokens,
            locale=locale,
        )
        if resp.content and not resp.has_tool_calls:
            # Emit responsive word chunks for smooth live streaming in the UI
            words = resp.content.split(" ")
            buf: list[str] = []
            for idx, w in enumerate(words):
                buf.append(w)
                if len(buf) >= 4 or idx == len(words) - 1:
                    chunk_text = " ".join(buf) + ("" if idx == len(words) - 1 else " ")
                    buf.clear()
                    yield LLMStreamChunk(delta=chunk_text, done=False)
        yield LLMStreamChunk(delta="", done=True, response=resp)


def _build_demo_orchestrator():
    """Build real 7-agent orchestrator using Gemini (250k TPM) + Groq 3-model fallback pools."""
    groq_key = os.getenv("GROQ_API_KEY", "").strip()
    gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
    if groq_key or gemini_key:
        sup_llm = DirectGroqAgentLLM(
            api_key=groq_key,
            gemini_api_key=gemini_key,
            gemini_models=[
                "gemini-3.1-flash-lite",
                "gemini-flash-latest",
                "gemini-3.1-flash-lite-preview",
            ],
            models=["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"],
        )
        fast_llm = DirectGroqAgentLLM(
            api_key=groq_key,
            gemini_api_key=gemini_key,
            gemini_models=[
                "gemini-3.1-flash-lite",
                "gemini-flash-latest",
                "gemini-3.1-flash-lite-preview",
            ],
            models=["openai/gpt-oss-20b", "qwen/qwen3.8-27b", "openai/gpt-oss-120b"],
        )
        qwen_llm = DirectGroqAgentLLM(
            api_key=groq_key,
            gemini_api_key=gemini_key,
            gemini_models=[
                "gemini-3.1-flash-lite-preview",
                "gemini-3.1-flash-lite",
                "gemini-flash-latest",
            ],
            models=["qwen/qwen3.8-27b", "openai/gpt-oss-20b", "openai/gpt-oss-120b"],
        )
        return build_multi_agent_orchestrator(
            agent_llm=sup_llm,
            specialist_llms={
                AgentRole.DIAGNOSTIC: fast_llm,
                AgentRole.DATA_ANALYST: fast_llm,
                AgentRole.OR_STRATEGIST: qwen_llm,
                AgentRole.COMPETITOR_STRATEGIST: qwen_llm,
                AgentRole.RESEARCH_PLAYBOOK: qwen_llm,
            },
            critic_llm=fast_llm,
            enable_llm_critic=True,
            database_url="",
        )
    return build_offline_orchestrator()


app = FastAPI(title="RITA Live 3D Defense Presentation Server")
orchestrator = _build_demo_orchestrator()


class DemoStreamRequest(BaseModel):
    message: str = Field(min_length=1, max_length=8000)
    locale: Locale = Locale.AR
    business_id: str = "demo_startup_egypt"
    niche: str = "ecommerce"
    currency: Currency = Currency.EGP
    profile_facts: dict[str, float] | None = None


def _build_seeded_profile(body: DemoStreamRequest) -> BusinessProfileSnapshot:
    """Populate a verified Living Business Profile snapshot from structured demo inputs."""
    profile = BusinessProfileSnapshot(
        business_id=body.business_id,
        name="RITA Demo Startup",
        niche=body.niche,
        locale=body.locale,
        currency=body.currency,
    )
    if not body.profile_facts:
        return profile

    facts_to_upsert: list[Fact] = []
    for raw_key, raw_val in body.profile_facts.items():
        if raw_val is None:
            continue
        try:
            canon_key = CanonicalFactKey(raw_key)
        except ValueError:
            continue
        spec = FACT_KEY_REGISTRY.get(canon_key)
        if spec is None:
            continue
        val = float(raw_val)
        if spec.unit == FactUnit.RATIO and val > 1.0:
            val = min(1.0, val / 100.0)
        if spec.min_value is not None and val < spec.min_value:
            val = spec.min_value
        if spec.max_value is not None and val > spec.max_value:
            val = spec.max_value
        facts_to_upsert.append(
            Fact(
                business_id=body.business_id,
                key=canon_key.value,
                value=val,
                unit=spec.unit,
                currency=body.currency if spec.unit == FactUnit.CURRENCY else None,
                provenance_type=ProvenanceType.USER_DATA,
                source_ref="live_demo_profile",
                confidence=1.0,
            )
        )
    if facts_to_upsert:
        profile = profile.upsert_facts(facts_to_upsert)
    return profile


@app.get("/api/health")
async def api_health() -> dict[str, Any]:
    has_gemini = bool(os.getenv("GEMINI_API_KEY", "").strip())
    has_groq = bool(os.getenv("GROQ_API_KEY", "").strip())
    return {
        "status": "ok",
        "live": True,
        "agentMode": orchestrator.agent_mode,
        "agentRoster": orchestrator.agent_roster,
        "llmConfigured": has_gemini or has_groq,
        "primaryAgentModel": (
            "gemini/gemini-3.1-flash-lite"
            if has_gemini
            else os.getenv("RITA_AGENT_LLM", "groq/openai/gpt-oss-120b")
        ),
    }


@app.post("/api/game-theory/multi-follower-stackelberg")
async def api_multi_follower_stackelberg(
    req: MultiFollowerStackelbergRequest,
) -> dict[str, Any]:
    """Run REAL SciPy HiGHS Backward Induction + 4-Follower Nash + LP Minimax."""
    try:
        result = solve_multi_follower_stackelberg(req)
        return result.model_dump(mode="json")
    except (GameTheoryModelError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/game-theory/stackelberg")
async def api_stackelberg(req: CompetitivePricingRequest) -> dict[str, Any]:
    """Run REAL 2-Player Stackelberg Price Leadership vs Bertrand-Nash solver."""
    try:
        result = solve_competitive_pricing(req)
        return result.model_dump(mode="json")
    except (GameTheoryModelError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/sessions/{session_id}/stream")
async def api_stream_session(
    session_id: str,
    body: DemoStreamRequest,
) -> StreamingResponse:
    """Stream REAL 7-Agent Multi-Agent Typed SSE events directly to the 3D UI."""
    profile = _build_seeded_profile(body)
    if profile.facts and hasattr(orchestrator, "profile_repo"):
        try:
            await orchestrator.profile_repo.upsert_facts(
                business_id=body.business_id,
                facts=list(profile.facts.values()),
            )
        except Exception:
            pass

    async def _event_generator() -> AsyncIterator[str]:
        seq = 0
        async for ev in orchestrator.stream_turn(
            session_id=session_id,
            user_message=body.message,
            profile=profile,
            locale=body.locale,
        ):
            seq += 1
            event_id = f"demo_{session_id}_{seq}"
            data_json = ev.data.model_dump_json()
            yield f"id: {event_id}\nevent: {ev.event}\ndata: {data_json}\n\n"

    return StreamingResponse(
        _event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/")
async def serve_index() -> FileResponse:
    return FileResponse(LANDING_DIR / "index.html")


app.mount("/", StaticFiles(directory=str(LANDING_DIR), html=True), name="landing")


if __name__ == "__main__":
    port = int(os.getenv("RITA_LANDING_PORT", "8765"))
    print(f"[RITA DEMO] Agent Mode: {orchestrator.agent_mode} | Roster: {orchestrator.agent_roster}")
    print(f"[RITA DEMO] Open http://127.0.0.1:{port}/ in your browser")
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="info")
