# core/orchestrator
**Owner:** يوسف مصطفى

Fixed 6-stage LangGraph `StateGraph` (`intake -> diagnostic -> compute -> optimize -> plan -> report`), Postgres Checkpointer hook, `ToolResult[T]` failure/retry coordination, and Typed SSE streaming.

## Modules
- `state.py`: `RitaGraphState` TypedDict & `OrchestratorIntent`.
- `execution.py`: `execute_async_tool_with_retry` / `execute_sync_tool_with_retry`, `DEFAULT_RETRY_POLICIES`, `RetryableToolError`, `FatalToolError`.
- `checkpointer.py`: `create_orchestrator_checkpointer` bridging to خيري's Postgres checkpointer (`core/profile/checkpointer.py`) with `MemorySaver` local fallback.
- `tool_bridge.py`: Safe AI ↔ Engine/OR bridge mapping `BusinessProfileSnapshot` → strict Pydantic requests.
- `graph.py`: `RitaOrchestrator` (`run_turn` + `stream_turn` returning `AsyncIterator[StreamEvent]`).

## Specifications
- [`docs/specs/sse_protocol.md`](../../docs/specs/sse_protocol.md)
- [`docs/specs/tool_contracts_and_pipeline.md`](../../docs/specs/tool_contracts_and_pipeline.md)

## Dependencies
- `Fact` schema & Postgres Checkpointer from **خيري** (`core/profile`)
- Strict `OptimizationRequest` & solvers from **سمعان** (`core/optimization`)
