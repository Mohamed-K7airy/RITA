# apps/api — Rita AI Core & OR FastAPI Service

FastAPI async service exposing:
- `GET /health` — liveness check, registered OR models, and Playwright PDF availability.
- `GET /v1/capabilities` — OR Contract v1 capability discovery (Bearer token protected when `OR_SERVICE_TOKEN` is set).
- `POST /v1/optimize` — HMAC-SHA256 signed Operations Research v1 bridge (`X-Timestamp`, `X-Signature`) connecting `Rita-Backend` directly to `core/optimization` (all 4 LP/MILP models).
- `POST /sessions/{session_id}/stream` — Typed SSE streaming endpoint implementing `docs/specs/sse_protocol.md` for `apps/web`.

## Quick Start

```powershell
uvicorn apps.api.main:app --host 127.0.0.1 --port 8001 --reload
```

## Environment Variables

- `OR_SERVICE_TOKEN` — optional shared Bearer token for `/v1/*` endpoints.
- `OR_HMAC_SECRET` — optional HMAC-SHA256 secret matching `Rita-Backend/.env`.
- `RITA_USE_AUTONOMOUS_AGENT` — set `true` to use `build_production_agent()` instead of the deterministic offline orchestrator.
- `RITA_CORS_ORIGINS` — comma-separated CORS allow-list (default `http://localhost:3000,http://127.0.0.1:3000`).
