"""The engine must agree with the placeholder the orchestrator ships today.

`core/orchestrator/tool_bridge.compute_baseline_financials` is Youssef's
temporary implementation. Until the orchestrator adapter calls
`core.engine.compute`, both run in the repo and must not disagree on the
numbers they share. Delete this file once the adapter points at the engine.
"""

from core.contracts.financial import FinancialComputeRequest
from core.engine import compute
from core.orchestrator.tool_bridge import compute_baseline_financials


def request() -> FinancialComputeRequest:
    return FinancialComputeRequest(
        business_id="biz-1",
        avg_order_value=500.0,
        cogs_per_order=200.0,
        shipping_cost_per_order=50.0,
        cod_fee_per_order=10.0,
        cod_return_rate=0.2,
        return_shipping_loss=60.0,
        monthly_orders=100.0,
        monthly_ad_budget=5000.0,
        fixed_monthly_costs=8000.0,
    )


def test_shared_numbers_match_the_orchestrator_fallback() -> None:
    ours = compute(request())
    theirs = compute_baseline_financials(request())
    assert ours.net_margin_per_order == theirs.net_margin_per_order
    assert ours.cod_return_loss_per_order == theirs.cod_return_loss_per_order
    assert ours.breakeven_cpa == theirs.breakeven_cpa
    assert ours.monthly_net_profit == theirs.monthly_net_profit
    assert ours.scenarios.pessimistic == theirs.scenarios.pessimistic
    assert ours.scenarios.base == theirs.scenarios.base
    assert ours.scenarios.optimistic == theirs.scenarios.optimistic


def test_breakeven_roas_matches_to_the_fallback_precision() -> None:
    ours = compute(request())
    theirs = compute_baseline_financials(request())
    assert round(ours.breakeven_roas, 2) == theirs.breakeven_roas
