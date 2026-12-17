# core/orchestrator
**Owner:** يوسف مصطفى

Autonomous tool-calling Rita Agent (`core/orchestrator/agent`) + backward-compatible 6-stage deterministic offline pipeline (`intake -> diagnostic -> compute -> optimize -> plan -> report`), Postgres Checkpointer hook, `ToolResult[T]` retry coordination, Number Slots, and live Typed SSE streaming.

## Modules
- `agent/`: Native tool-calling, adaptive-reasoning Rita Agent (`gpt-oss-120b` via Groq/Cerebras/LiteLLM):
  - `loop.py`: `AutonomousAgentRunner` (`run_turn` + real-time `stream_turn` with parallel tool execution, live `agent.step` events, and Trust Gate recovery).
  - `tools/`: 12 typed Pydantic tools (each enforcing a mandatory `reason` field) across profile, financial engine, all 4 OR models, playbooks, market research, Polars sales upload, memory inspection, `think_deeper`, and terminal `ask_user`.
  - `registry.py`: `AgentToolRegistry` + `discover_implemented_or_models`.
  - `guardrails.py`: `AgentGuardrails` (schema validation, duplicate-call caching, step/time budget, adaptive `reasoning_effort` escalation).
  - `slots.py`: `NumberSlotRegistry` + `SlotStreamRenderer` (`[[slot_id]]` streaming substitution preventing numeric hallucination).
  - `memory.py`: Bounded `AgentMemory` persisted across turns via LangGraph checkpointer.
  - `prompts.py`: Cache-friendly static system prompt (`STATIC_AGENT_SYSTEM_PROMPT`) + compact dynamic context builder.
- `factory.py`: `build_production_agent()` (autonomous agent wired to all 5 AI Core streams) & `build_offline_orchestrator()` (zero-API-key deterministic CI/demo runner).
- `state.py`: `RitaGraphState` TypedDict & `OrchestratorIntent`.
- `execution.py`: `execute_async_tool_with_retry` / `execute_sync_tool_with_retry`, `DEFAULT_RETRY_POLICIES`, `RetryableToolError`, `FatalToolError`.
- `checkpointer.py`: `create_orchestrator_checkpointer` bridging to خيري's Postgres checkpointer (`core/profile/checkpointer.py`) with `MemorySaver` local fallback.
- `tool_bridge.py`: Safe AI ↔ Engine/OR bridge mapping `BusinessProfileSnapshot` (+ ephemeral `scenario_overrides`) → strict Pydantic requests.
- `graph.py`: `RitaOrchestrator` (`run_turn` + `stream_turn` returning `AsyncIterator[StreamEvent]`).

## Specifications
- [`docs/specs/sse_protocol.md`](../../docs/specs/sse_protocol.md)
- [`docs/specs/tool_contracts_and_pipeline.md`](../../docs/specs/tool_contracts_and_pipeline.md)

## Dependencies
- `Fact` schema & Postgres Checkpointer from **خيري** (`core/profile`)
- Strict `OptimizationRequest` & solvers from **سمعان** (`core/optimization`)
