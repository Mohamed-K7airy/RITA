# ToolResult Contract, Pipeline Order & Failure Handling Specification (`v1.0`)

**Owner:** يوسف مصطفى (`core/orchestrator`)  
**Code Contracts:** [`core/contracts/tools.py`](../../core/contracts/tools.py) • [`core/orchestrator/execution.py`](../../core/orchestrator/execution.py)

---

## 1. Locked `ToolResult[T]` Envelope
Every tool invoked inside `RitaOrchestrator` returns a `ToolResult[T]` with:
- `tool_name`: canonical identifier (e.g. `diagnostic.extract_facts`, `engine.compute`, `optimization.budget_allocation`, `playbooks.select`, `research.get_cached_bundle`, `trust.verify_text`)
- `stage`: one of `intake | diagnostic | compute | optimize | plan | report`
- `status`: `ok | missing_inputs | retryable_error | fatal_error | skipped`
- `data`: typed Pydantic payload (`T | None`)
- `missing_facts`: list of missing `CanonicalFactKey` strings when `status == missing_inputs`
- `error_code` / `error_message`: structured failure diagnostics
- `attempts`, `latency_ms`, `provenance_type`, `degraded`

---

## 2. Fixed 6-Stage Execution Order & Failure/Retry Matrix

| # | Stage | Tools Invoked | Owner | Default Retries | Timeout | Failure Behavior |
|---|---|---|---|---:|---:|---|
| 1 | `intake` | `gateway.scrub_pii`, `profile.get_snapshot` | خيري | 2 | 2000ms | Fail-safe fallback to incoming snapshot if DB unreachable |
| 2 | `diagnostic` | `diagnostic.extract_facts`, `profile.upsert_facts`, `classify_business` | خيري | 3 | 5000ms | Degrade gracefully to existing profile facts; route to diagnostic prompt if required facts missing |
| 3 | `compute` | `engine.compute` | عمر / Engine | 2 | 1000ms | Emit `stream.error` & abort numeric report (NEVER let LLM guess calculations) |
| 4 | `optimize` | `optimization.<model>` | سمعان | 2 | 2000ms | Emit `stream.error` & abort numeric report (Infeasibility returns `INFEASIBLE_RELAXED`, NOT an error) |
| 5 | `plan` | `playbooks.select`, `research.get_cached_bundle` | جشوا | 2 | 2000ms | Non-blocking; if playbook `required_facts` missing, surface follow-up questions; cached research degrades cleanly to `None` |
| 6 | `report` | `gateway.stream_text`, `trust.verify_text` | خيري + أمير | 2 | 10000ms | If LLM fails numeric verification or Critic pass, retry ONCE with `trust_feedback`; if still failing, fall back to deterministic verified summary |

---

## 3. Rules Enforced Across All 5 Streams
1. **No LLM arithmetic:** All math runs in `compute` (`core/engine`) and `optimize` (`core/optimization`).
2. **Honest uncertainty:** Missing facts trigger explicit diagnostic/playbook questions; unverified playbooks carry honest `evidence_status`.
3. **Background-only research:** `plan` ONLY calls `researcher.get_cached_bundle(...)` (O(1) read); `run_background_research(...)` runs out-of-band.
4. **Full auditability:** Every `ToolResult.audit_entry()` is appended to `ReportPayload.tool_trace`.
