"""Rita FastAPI AI Core Service (`apps/api/main.py`).

Exposes:
  1. `GET /health` — liveness & capability probe.
  2. `GET /v1/capabilities` & `POST /v1/optimize` — HMAC-signed Operations Research Bridge v1
     connecting `Rita-Backend` directly to `core/optimization` (all 4 LP/MILP models).
  3. `POST /sessions/{session_id}/stream` — Typed SSE Streaming endpoint implementing
     `docs/specs/sse_protocol.md` for `apps/web/src/stream/sseTransport.ts`.
"""

from __future__ import annotations

import json
import os
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any
from uuid import uuid4

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from apps.api.or_bridge import (
    OR_CONTRACT_VERSION,
    OR_MODEL_VERSION,
    solve_or_bridge_v1,
    verify_or_signature,
)
from apps.api.profile_sync import (
    build_business_snapshot_from_payload,
    build_facts_from_payload,
)
from core.contracts.common import Currency, Locale
from core.contracts.facts import BusinessProfileSnapshot
from core.contracts.game_theory import (
    CompetitivePricingRequest,
    MultiFollowerStackelbergRequest,
)
from core.game_theory import (
    GameTheoryModelError,
    solve_competitive_pricing,
    solve_multi_follower_stackelberg,
)
from core.optimization.registry import OptimizationRegistry
from core.orchestrator.factory import (
    build_multi_agent_orchestrator,
    build_offline_orchestrator,
    build_production_agent,
)
from core.orchestrator.graph import RitaOrchestrator
from core.profile import PostgresProfileRepository
from core.reports.pdf import is_available as is_pdf_available

load_dotenv(Path(__file__).resolve().parents[2] / ".env", override=False)


class SessionStreamRequest(BaseModel):
    """Request body for `POST /sessions/{session_id}/stream` (Typed SSE protocol)."""

    message: str = Field(min_length=1, max_length=8000)
    locale: Locale = Locale.EN
    attachment_ids: list[str] = Field(default_factory=list)
    business_id: str | None = None
    niche: str = "ecommerce"
    currency: Currency = Currency.EGP


def _parse_cors_origins() -> list[str]:
    raw = os.getenv("RITA_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


_LLM_KEY_ENV_VARS: tuple[str, ...] = (
    "GROQ_API_KEY",
    "CEREBRAS_API_KEY",
    "GEMINI_API_KEY",
    "OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
)


def _has_configured_llm_key() -> bool:
    return any(bool(os.getenv(k, "").strip()) for k in _LLM_KEY_ENV_VARS)


def _build_default_orchestrator() -> RitaOrchestrator:
    raw_multi = os.getenv("RITA_USE_MULTI_AGENT", "").strip().lower()
    raw_single = os.getenv("RITA_USE_AUTONOMOUS_AGENT", "").strip().lower()
    enable_critic = os.getenv("RITA_ENABLE_LLM_CRITIC", "true").strip().lower() not in {
        "0",
        "false",
        "no",
    }

    if raw_multi in {"1", "true", "yes"}:
        return build_multi_agent_orchestrator(enable_llm_critic=enable_critic)
    if raw_multi in {"0", "false", "no"}:
        if raw_single in {"1", "true", "yes"}:
            return build_production_agent()
        return build_offline_orchestrator()

    if raw_single in {"1", "true", "yes"}:
        return build_production_agent()

    # Auto-activate 7-agent Multi-Agent + Game Theory whenever an LLM key is configured
    if _has_configured_llm_key():
        return build_multi_agent_orchestrator(enable_llm_critic=enable_critic)
    return build_offline_orchestrator()


def create_app(
    *,
    orchestrator: RitaOrchestrator | None = None,
    or_registry: OptimizationRegistry | None = None,
    profile_repo: Any | None = None,
    service_token: str | None = None,
    hmac_secret: str | None = None,
) -> FastAPI:
    """Create the configured FastAPI application (supports DI for clean testing)."""
    app = FastAPI(
        title="Rita AI Core & OR Service",
        version="0.1.0",
        description="Bilingual AI Business Decision Orchestrator (Typed SSE) & OR Solver Bridge",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=_parse_cors_origins(),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    registry = or_registry or OptimizationRegistry()
    orch = orchestrator or _build_default_orchestrator()
    repo_holder: dict[str, Any] = {"repo": profile_repo}

    def _get_profile_repo() -> Any | None:
        if repo_holder["repo"] is not None:
            return repo_holder["repo"]
        dsn = os.getenv("RITA_DATABASE_URL", "").strip()
        if not dsn:
            return None
        repo_holder["repo"] = PostgresProfileRepository(dsn)
        return repo_holder["repo"]

    def _expected_token() -> str:
        if service_token is not None:
            return service_token
        return os.getenv("OR_SERVICE_TOKEN", "").strip()

    def _expected_hmac() -> str:
        if hmac_secret is not None:
            return hmac_secret
        return os.getenv("OR_HMAC_SECRET", "").strip()

    def _check_bearer(request: Request) -> None:
        expected = _expected_token()
        if not expected:
            return
        auth = request.headers.get("authorization", "")
        if auth != f"Bearer {expected}":
            raise HTTPException(status_code=401, detail="Unauthorized service token")

    def _check_hmac(request: Request, raw_body: bytes) -> None:
        secret = _expected_hmac()
        if not secret:
            return
        valid = verify_or_signature(
            timestamp=request.headers.get("x-timestamp"),
            signature=request.headers.get("x-signature"),
            raw_body=raw_body,
            secret=secret,
        )
        if not valid:
            raise HTTPException(status_code=401, detail="Invalid HMAC signature")

    @app.get("/health")
    async def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "contractVersion": OR_CONTRACT_VERSION,
            "models": [m.value for m in registry.list_models()],
            "gameTheoryModels": [
                "stackelberg_price_leadership",
                "multi_follower_stackelberg",
            ],
            "agentMode": orch.agent_mode,
            "agentRoster": orch.agent_roster,
            "pdfAvailable": is_pdf_available(),
            "profileDbConfigured": bool(
                repo_holder["repo"] is not None or os.getenv("RITA_DATABASE_URL", "").strip()
            ),
        }

    @app.get("/v1/capabilities")
    async def get_capabilities(request: Request) -> dict[str, Any]:
        _check_bearer(request)
        return {
            "contractVersion": OR_CONTRACT_VERSION,
            "models": [
                {"name": model.value, "modelVersion": OR_MODEL_VERSION}
                for model in registry.list_models()
            ],
            "gameTheoryModels": [
                {
                    "name": "stackelberg_price_leadership",
                    "equilibria": ["stackelberg", "bertrand_nash", "naive_baseline"],
                },
                {
                    "name": "multi_follower_stackelberg",
                    "equilibria": [
                        "backward_induction",
                        "normal_form_pure_nash",
                        "normal_form_mixed_nash",
                        "minimax_lp",
                    ],
                },
            ],
            "multiAgent": {
                "mode": orch.agent_mode,
                "roster": orch.agent_roster,
            },
        }

    @app.post("/v1/game-theory/stackelberg")
    async def post_stackelberg_game(request: Request) -> dict[str, Any]:
        """Solve a deterministic Stackelberg / Bertrand-Nash competitive pricing game."""
        _check_bearer(request)
        raw_body = await request.body()
        _check_hmac(request, raw_body)

        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid JSON body: {exc}") from exc

        try:
            game_req = CompetitivePricingRequest.model_validate(payload)
            result = solve_competitive_pricing(game_req)
            return result.model_dump(mode="json")
        except (GameTheoryModelError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/v1/game-theory/multi-follower-stackelberg")
    async def post_multi_follower_stackelberg(request: Request) -> dict[str, Any]:
        """Solve the 1-Leader, 4-Follower Stackelberg game via Backward Induction + LP Minimax."""
        _check_bearer(request)
        raw_body = await request.body()
        _check_hmac(request, raw_body)

        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid JSON body: {exc}") from exc

        try:
            coord_req = MultiFollowerStackelbergRequest.model_validate(payload)
            result = solve_multi_follower_stackelberg(coord_req)
            return result.model_dump(mode="json")
        except (GameTheoryModelError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/v1/optimize")
    async def post_optimize(request: Request) -> dict[str, Any]:
        _check_bearer(request)
        raw_body = await request.body()
        _check_hmac(request, raw_body)

        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid JSON body: {exc}") from exc

        if payload.get("contractVersion") != OR_CONTRACT_VERSION:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported contractVersion: {payload.get('contractVersion')}",
            )

        request_id = str(payload.get("requestId") or f"req_{uuid4().hex[:8]}")
        model = str(payload.get("model") or "")
        inputs = payload.get("inputs") or {}
        options = payload.get("options") or {}

        try:
            return solve_or_bridge_v1(
                registry=registry,
                request_id=request_id,
                model=model,
                inputs=inputs,
                options=options,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"OR solver error: {exc}") from exc

    @app.post("/v1/profile/business")
    async def sync_profile_business(request: Request) -> dict[str, Any]:
        _check_bearer(request)
        raw_body = await request.body()
        _check_hmac(request, raw_body)

        repo = _get_profile_repo()
        if repo is None:
            raise HTTPException(status_code=503, detail="RITA_DATABASE_URL is not configured")

        try:
            payload = json.loads(raw_body.decode("utf-8"))
            snapshot = build_business_snapshot_from_payload(payload)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid business payload: {exc}") from exc

        try:
            await repo.save_business_metadata(snapshot)
            return {"status": "ok", "businessId": snapshot.business_id}
        except Exception as exc:
            raise HTTPException(
                status_code=500, detail=f"Supabase business sync error: {exc}"
            ) from exc

    @app.post("/v1/profile/facts")
    async def sync_profile_facts(request: Request) -> dict[str, Any]:
        _check_bearer(request)
        raw_body = await request.body()
        _check_hmac(request, raw_body)

        repo = _get_profile_repo()
        if repo is None:
            raise HTTPException(status_code=503, detail="RITA_DATABASE_URL is not configured")

        try:
            payload = json.loads(raw_body.decode("utf-8"))
            business_id = str(payload.get("businessId") or "").strip()
            raw_facts = payload.get("facts") or []
            if not business_id or not isinstance(raw_facts, list):
                raise ValueError("businessId and facts[] are required")
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid facts payload: {exc}") from exc

        valid_facts, skipped = build_facts_from_payload(business_id, raw_facts)
        if not valid_facts:
            return {"status": "ok", "businessId": business_id, "syncedCount": 0, "skipped": skipped}

        try:
            updated = await repo.upsert_facts(business_id, valid_facts)
            return {
                "status": "ok",
                "businessId": business_id,
                "syncedCount": len(valid_facts),
                "totalFacts": len(updated.facts),
                "skipped": skipped,
            }
        except Exception as exc:
            raise HTTPException(
                status_code=500, detail=f"Supabase facts sync error: {exc}"
            ) from exc

    @app.get("/v1/profile/{business_id}")
    async def get_profile_snapshot(business_id: str, request: Request) -> dict[str, Any]:
        _check_bearer(request)
        repo = _get_profile_repo()
        if repo is None:
            raise HTTPException(status_code=503, detail="RITA_DATABASE_URL is not configured")

        snapshot = await repo.get_snapshot(business_id)
        if snapshot is None:
            raise HTTPException(status_code=404, detail="Business profile not found in Supabase")

        return {
            "status": "ok",
            "businessId": snapshot.business_id,
            "factCount": len(snapshot.facts),
            "profile": snapshot.model_dump(mode="json"),
        }

    @app.post("/sessions/{session_id}/stream")
    @app.post("/api/v1/sessions/{session_id}/stream")
    async def stream_session(session_id: str, body: SessionStreamRequest) -> StreamingResponse:
        business_id = body.business_id or f"biz_{session_id}"
        repo = _get_profile_repo()
        profile = None
        if repo is not None:
            try:
                profile = await repo.get_snapshot(business_id)
            except Exception:
                profile = None
        if profile is None:
            profile = BusinessProfileSnapshot(
                business_id=business_id,
                niche=body.niche,
                locale=body.locale,
                currency=body.currency,
            )

        async def _event_generator() -> AsyncIterator[str]:
            seq = 0
            async for ev in orch.stream_turn(
                session_id=session_id,
                user_message=body.message,
                profile=profile,
                locale=body.locale,
            ):
                seq += 1
                event_id = f"evt_{session_id}_{seq}"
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

    return app


app = create_app()
