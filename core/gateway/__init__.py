"""Rita Multi-LLM Gateway (`core/gateway` — Owner: خيري)."""

from core.gateway.client import GatewayConfig, GatewayExecutionError, LiteLLMGateway
from core.gateway.cost_tracker import CostTracker, LLMCallMetric, estimate_cost_usd
from core.gateway.pii_filter import PIIScrubResult, scrub_pii, scrub_pii_with_audit

__all__ = [
    "CostTracker",
    "GatewayConfig",
    "GatewayExecutionError",
    "LLMCallMetric",
    "LiteLLMGateway",
    "PIIScrubResult",
    "estimate_cost_usd",
    "scrub_pii",
    "scrub_pii_with_audit",
]
