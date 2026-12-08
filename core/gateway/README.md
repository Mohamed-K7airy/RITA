# core/gateway
**Owner:** محمد خيري

Unified Multi-LLM provider router (`LiteLLM`), async token streaming, structured Pydantic extraction, cost/latency tracking, and PII scrubbing (`pii_filter`).

## Contract to Implement
- `LLMGatewayProtocol` in [`core/contracts/protocols.py`](../contracts/protocols.py)

## Starter Files Ready for You
- `pii_filter.py`: Base PII scrubber (extend for Egyptian/Gulf phone formats, emails, names, IDs without touching business numbers).
- `client.py`: `LiteLLMGateway` implementing `LLMGatewayProtocol`.

## How It Plugs Into `core/orchestrator`
```python
from core.gateway import LiteLLMGateway
from core.orchestrator import OrchestratorDependencies, RitaOrchestrator

orch = RitaOrchestrator(
    OrchestratorDependencies(gateway=LiteLLMGateway(), use_llm_for_synthesis=True)
)
```

## Acceptance Criteria
1. `isinstance(LiteLLMGateway(), LLMGatewayProtocol)` passes.
2. Zero PII leaks in `pii_filter` unit tests (phones, emails, names redacted; budgets/ratios preserved).
3. Automatic fallback from primary to fallback model on timeout/rate-limit.
4. Token usage and cost logged per call.
