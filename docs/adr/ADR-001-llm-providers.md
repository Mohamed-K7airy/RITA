# ADR-001: Multi-LLM Provider Selection & Fallback Strategy

- **Status:** Accepted
- **Date:** 2026-12-09
- **Owners:** محمد خيري، يوسف مصطفى، جشوا

## Context
Rita serves bilingual (English + Egyptian/MSA Arabic) business founders with two distinct LLM workloads:
1. **Structured JSON extraction** (`complete_structured`): extracting canonical numeric facts from colloquial Arabic/English chats into strict Pydantic v2 schemas.
2. **Real-time SSE synthesis** (`stream_text`): explaining deterministic financial and Operations Research (OR) results at low Time-to-First-Token (TTFT) with zero numeric hallucination.

Relying on a single LLM vendor creates availability, rate-limit, and pricing risks.

## Decision
1. **Unified Router (`LiteLLM`):** All LLM calls route exclusively through `core/gateway/LiteLLMGateway` implementing `LLMGatewayProtocol`. Direct SDK imports (`openai`, `anthropic`, `google-genai`) are forbidden inside domain modules.
2. **Primary Model:** `gemini/gemini-2.5-flash` — strong Egyptian Arabic & English comprehension, fast streaming TTFT, native JSON schema adherence, and low cost per 1M tokens.
3. **Fallback Chain:** `openai/gpt-4o-mini` (default fallback; extensible via `RITA_FALLBACK_LLMS` env var to include `anthropic/claude-3-5-haiku-latest`).
4. **Fallback Policy:**
   - For `complete_structured`: automatically fall back on timeout, rate-limit, provider 5xx, or Pydantic validation error.
   - For `stream_text`: automatically fall back if failure occurs **before the first yielded token**; mid-stream failures raise `GatewayExecutionError` so `core/orchestrator` can fall back cleanly to the deterministic verified renderer.
5. **Observability:** Every call records `LLMCallMetric` (`model`, `prompt_tokens`, `completion_tokens`, `estimated_cost_usd`, `latency_ms`, `fallback_used`) in `CostTracker`.

## Consequences
- Zero vendor lock-in; switching primary/fallback models requires only environment variable changes (`RITA_PRIMARY_LLM`, `RITA_FALLBACK_LLMS`).
- Cost and fallback rates are measurable per session and hookable into Langfuse/DB.
