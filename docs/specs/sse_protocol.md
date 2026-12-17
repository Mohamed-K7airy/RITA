# Rita Typed Multi-Channel SSE Protocol Specification (`v1.0`)

**Owner:** يوسف مصطفى (`core/orchestrator`)  
**Consumers:** `apps/api` (FastAPI SSE endpoint) • `apps/web` (`@microsoft/fetch-event-source`)  
**Source of Truth in Code:** [`core/contracts/events.py`](../../core/contracts/events.py)

---

## 1. Transport & Endpoint Contract
- **Endpoint:** `POST /api/v1/sessions/{session_id}/stream`
- **Content-Type:** `text/event-stream; charset=utf-8`
- **Cancellation:** Client passes `AbortController`; backend cancels the async generator immediately.
- **Reconnection:** Every event supports optional `id: <event_id>` for `Last-Event-ID` resume.
- **Wire Format:**
```text
id: evt_01
event: <event_name>
data: <UTF-8 JSON object without literal newlines>

```

---

## 2. Canonical Event Ordering Guarantee (Full 6-Stage Turn)

```text
1. stage.update   (step="intake", status="running" -> "completed")
2. stage.update   (step="diagnostic", status="running")
3. profile.patch  (only when new/updated Facts were extracted; includes version & provenance)
4. stage.update   (step="diagnostic", status="completed")
   ──[If core facts missing -> jump to #12 text.delta (diagnostic questions) -> #15 stream.done]──
5. stage.update   (step="compute", status="running")
6. engine.result  (deterministic unit economics + 3 scenarios)
7. stage.update   (step="compute", status="completed")
8. stage.update   (step="optimize", status="running")
9. or.result      (optimal allocation, uplift, binding shadow prices, optional relaxation)
10. stage.update  (step="optimize", status="completed")
11. stage.update  (step="plan", status="running")
    plan.ready    (hard-filtered playbooks OR missing_required_facts + cached research_bundle_id)
    stage.update  (step="plan", status="completed")
12. stage.update  (step="report", status="running")
    text.delta*   (1..N streamed markdown chunks — 60fps block memoized on frontend)
13. trust.verified (verified_numbers, unverified_numbers, passed, critic_passed)
14. report.ready  (report_id, locale, export_formats: ["pdf", "docx"])
    stage.update  (step="report", status="completed")
15. stream.done   (ALWAYS last event: message_id, latency_ms, report_ready)
```

On tool failure, `stream.error` is emitted with `code`, `stage`, `retryable`, `message_en`, and `message_ar`, followed by `stage.update(status="failed")` and a safe `stream.done(report_ready=False)`.

---

## 3. Event Payloads Reference

| `event` | Producer Stage | Key Fields |
|---|---|---|
| `stage.update` | All 6 stages | `step` (`intake\|diagnostic\|compute\|optimize\|plan\|report`), `status` (`running\|completed\|skipped\|failed`), `label_en`, `label_ar` |
| `agent.step` | Autonomous Agent | `step_index`, `tool`, `reason` (LLM justification for selecting this tool), `status` (`running\|completed\|blocked\|failed`), `reasoning_effort`, `latency_ms` |
| `profile.patch` | `diagnostic` | `facts_updated`: `[{key, value, currency, type, version}]` |
| `engine.result` | `compute` | `net_margin_per_order`, `breakeven_cpa`, `breakeven_roas`, `monthly_net_profit`, `scenarios` |
| `or.result` | `optimize` | `model_name`, `status`, `objective_uplift_pct`, `baseline_objective`, `optimal_objective`, `allocations`, `binding_constraint`, `shadow_prices`, `relaxation_summary` |
| `plan.ready` | `plan` | `playbooks` (`[{playbook_id, title, evidence_status, steps}]`), `missing_required_facts`, `research_bundle_id` |
| `text.delta` | `report` | `delta` (UTF-8 markdown chunk) |
| `trust.verified` | `report` | `verified_numbers`, `unverified_numbers`, `badges_attached`, `passed`, `critic_passed` |
| `report.ready` | `report` | `report_id`, `locale`, `export_formats` |
| `stream.error` | Any stage | `code`, `stage`, `retryable`, `message_en`, `message_ar` |
| `stream.done` | Terminal | `message_id`, `latency_ms`, `report_ready` |
