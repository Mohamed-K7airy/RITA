# core/orchestrator
**Owner:** يوسف مصطفى

7-Agent Multi-Agent System (`core/orchestrator/multi_agent`) + Autonomous tool-calling Rita Agent (`core/orchestrator/agent`) + backward-compatible 6-stage deterministic offline pipeline (`intake -> diagnostic -> compute -> optimize -> plan -> report`), Postgres Checkpointer hook, `ToolResult[T]` retry coordination, Number Slots, and live Typed SSE streaming.

## Modules
- `multi_agent/`: Supervisor-led 7-agent collaborative team with Game Theory & Reflection:
  - `specs.py`: Role roster (`supervisor`, `diagnostic`, `data_analyst`, `or_strategist`, `competitor_strategist`, `research_playbook`, `critic`) with scoped tool sets and prompts.
  - `supervisor.py`: `MultiAgentRunner` (`run_turn` + `stream_turn` with parallel specialist delegation, Single-Leader Multi-Follower Stackelberg coordination via `coordinate_team_stackelberg`, profile-mutation ordering, Critic reflection + Minimax safety loop, and `agent_role`-tagged SSE events).
  - `specialist.py`: `SpecialistAgentRunner` running each domain specialist over its scoped tools and shared `NumberSlotRegistry`.
  - `critic.py`: `CriticAgent` combining deterministic `TrustVerifierProtocol` checks with an optional LLM strategic reflection audit.
  - `handoff.py`: Typed delegation envelopes (`AgentDelegationRequest`, `AgentDelegationResult`, `CriticVerdict`) and `DelegateToAgentTool`.
- `agent/`: Native tool-calling, adaptive-reasoning Rita Agent (`gpt-oss-120b` via Groq/Cerebras/LiteLLM):
  - `loop.py`: `AutonomousAgentRunner` (`run_turn` + real-time `stream_turn` with parallel tool execution, live `agent.step` events, and Trust Gate recovery).
  - `tools/`: 13 typed Pydantic tools (each enforcing a mandatory `reason` field) across profile, financial engine, all 4 OR models, Stackelberg game-theory pricing (`simulate_competitor_response`), playbooks, market research, Polars sales upload, memory inspection, `think_deeper`, and terminal `ask_user`.
  - `registry.py`: `AgentToolRegistry` + `discover_implemented_or_models`.
  - `guardrails.py`: `AgentGuardrails` (schema validation, duplicate-call caching, step/time budget, adaptive `reasoning_effort` escalation).
  - `slots.py`: `NumberSlotRegistry` + `SlotStreamRenderer` (`[[slot_id]]` streaming substitution preventing numeric hallucination).
  - `memory.py`: Bounded `AgentMemory` persisted across turns via LangGraph checkpointer.
  - `prompts.py`: Cache-friendly static system prompt (`STATIC_AGENT_SYSTEM_PROMPT`) + compact dynamic context builder.
- `factory.py`: `build_multi_agent_orchestrator()` (7-agent system with Stackelberg game theory), `build_production_agent()` (single autonomous agent wired to all AI Core streams), & `build_offline_orchestrator()` (zero-API-key deterministic CI/demo runner).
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
