# apps/api — Rita AI Core & OR FastAPI Service

FastAPI async service exposing:
- `GET /health` — liveness check, registered OR models, and Playwright PDF availability.
- `GET /v1/capabilities` — OR Contract v1 capability discovery (Bearer token protected when `OR_SERVICE_TOKEN` is set).
- `POST /v1/optimize` — HMAC-SHA256 signed Operations Research v1 bridge (`X-Timestamp`, `X-Signature`) connecting `Rita-Backend` directly to `core/optimization` (all 4 LP/MILP models).
- `POST /v1/game-theory/stackelberg` — Deterministic 2-player Stackelberg price leadership & Bertrand-Nash endpoint (`core/game_theory`).
- `POST /v1/game-theory/multi-follower-stackelberg` — Single-Leader, Multi-Follower Stackelberg + Backward Induction + LP Minimax team coordination endpoint (`core/game_theory`).
- `POST /sessions/{session_id}/stream` — Typed SSE streaming endpoint implementing `docs/specs/sse_protocol.md` for `apps/web`.

## Quick Start

```powershell
uvicorn apps.api.main:app --host 127.0.0.1 --port 8001 --reload
```

## Environment Variables

- `OR_SERVICE_TOKEN` — optional shared Bearer token for `/v1/*` endpoints.
- `OR_HMAC_SECRET` — optional HMAC-SHA256 secret matching `Rita-Backend/.env`.
- `RITA_USE_MULTI_AGENT` — auto-enabled whenever any LLM API key (`GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, etc.) is configured; set `true` to force or `false` to disable the 7-agent Multi-Agent system (`build_multi_agent_orchestrator()`).
- `RITA_ENABLE_LLM_CRITIC` — toggle the Critic agent's LLM reflection pass (default `true`; deterministic numeric/constraint Trust Gate always runs).
- `RITA_USE_AUTONOMOUS_AGENT` — set `true` to use the single autonomous agent (`build_production_agent()`) instead of the deterministic offline orchestrator.
- `RITA_CORS_ORIGINS` — comma-separated CORS allow-list (default `http://localhost:3000,http://127.0.0.1:3000`).
