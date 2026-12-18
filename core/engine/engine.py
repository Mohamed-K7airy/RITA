"""The engine entry point: one request in, one result out. No I/O, no LLM.

`compute` accepts the shared contract's `FinancialComputeRequest` (or the engine's
`EngineRequest` with the extra inputs) and returns an `EngineResult`, which is a
`FinancialComputeResult` with the engine's additional numbers on it.
"""

from __future__ import annotations

from decimal import Decimal

from core.contracts.financial import (
    FinancialComputeRequest,
    FinancialScenarios,
)
from core.engine import breakeven, monthly, scenarios, sensitivity, unit_economics
from core.engine.contracts import (
    EngineResult,
    FinancialSensitivity,
    FinancialSensitivityCell,
)
from core.engine.money import q_money, q_ratio, to_decimal
from core.engine.provenance import ENGINE_VERSION, source_ref

GROSS_MARGIN_TOLERANCE = Decimal("0.02")


def _optional_decimal(value: float | None) -> Decimal | None:
    return None if value is None else to_decimal(value)


def _flags(
    request: FinancialComputeRequest,
    aov: Decimal,
    cogs: Decimal,
    orders: Decimal,
    served: Decimal,
    ad_budget: Decimal,
    capacity: Decimal | None,
    net_margin_per_order: Decimal,
    breakeven_orders_value: Decimal | None,
    profit: Decimal,
    ltv_capped: bool,
    orders_to_target_value: Decimal | None,
) -> list[str]:
    """Data-quality and constraint notes for the caller and the report."""
    flags: list[str] = []
    if request.cod_return_rate >= 1:
        flags.append("all_orders_returned")
    if served == 0:
        flags.append("zero_orders")
    if net_margin_per_order <= 0:
        flags.append("negative_unit_margin")
    if breakeven_orders_value is None:
        flags.append("breakeven_unreachable")
    if ad_budget == 0:
        flags.append("no_ad_budget")
    if capacity is not None and orders > capacity:
        flags.append("capacity_constrained")
    if getattr(request, "available_working_capital", None) is not None and profit >= 0:
        flags.append("cashflow_positive")
    if ltv_capped:
        flags.append("repeat_rate_capped")
    gross_margin = getattr(request, "gross_margin_ratio", None)
    if gross_margin is not None and aov > 0:
        implied = (aov - cogs) / aov
        if abs(implied - to_decimal(gross_margin)) > GROSS_MARGIN_TOLERANCE:
            flags.append("gross_margin_mismatch")
    has_target = getattr(request, "target_monthly_net_profit", None) is not None
    if has_target and orders_to_target_value is None:
        flags.append("target_unreachable")
    return flags


def compute(request: FinancialComputeRequest) -> EngineResult:
    """Run every deterministic calculation for one request."""
    aov = to_decimal(request.avg_order_value)
    cogs = to_decimal(request.cogs_per_order)
    shipping = to_decimal(request.shipping_cost_per_order)
    cod_fee = to_decimal(request.cod_fee_per_order)
    return_loss = to_decimal(request.return_shipping_loss)
    return_rate = to_decimal(request.cod_return_rate)
    orders = to_decimal(request.monthly_orders)
    ad_budget = to_decimal(request.monthly_ad_budget)
    fixed_costs = to_decimal(request.fixed_monthly_costs)
    capacity = _optional_decimal(getattr(request, "monthly_fulfilment_capacity", None))
    working_capital = _optional_decimal(getattr(request, "available_working_capital", None))
    target = _optional_decimal(getattr(request, "target_monthly_net_profit", None))
    cac = _optional_decimal(getattr(request, "blended_cac", None))

    margin = unit_economics.delivered_margin(aov, cogs, shipping, cod_fee)
    loss = unit_economics.return_loss_per_order(shipping, return_loss, return_rate)
    net_margin_per_order = unit_economics.net_margin(
        aov, cogs, shipping, cod_fee, return_loss, return_rate
    )

    served = monthly.effective_orders(orders, capacity)
    delivered_orders = served * (Decimal(1) - return_rate)
    revenue = monthly.monthly_revenue(aov, delivered_orders)
    contribution = monthly.monthly_contribution(net_margin_per_order, served)
    profit = monthly.monthly_net_profit(contribution, ad_budget, fixed_costs)

    breakeven_cpa_value = breakeven.breakeven_cpa(net_margin_per_order)
    breakeven_roas_value = breakeven.breakeven_roas(aov, breakeven_cpa_value)
    breakeven_orders_value = breakeven.breakeven_orders(fixed_costs, net_margin_per_order)
    breakeven_revenue_value = breakeven.breakeven_revenue(
        breakeven_orders_value, aov, return_rate
    )
    orders_to_target_value = breakeven.orders_to_target(
        target, ad_budget, fixed_costs, net_margin_per_order
    )

    repeat_rate = to_decimal(getattr(request, "repeat_purchase_rate", 0.0))
    ltv_value, ltv_capped = unit_economics.lifetime_value(margin, repeat_rate)
    payback_value = unit_economics.cac_payback_orders(cac, margin)
    ltv_to_cac_value: Decimal | None = None
    if ltv_value is not None and cac is not None and cac > 0:
        ltv_to_cac_value = ltv_value / cac

    runway = monthly.runway_months(working_capital, profit)
    utilisation = served / capacity if capacity is not None and capacity > 0 else None

    scenario_values = scenarios.three_scenarios(
        aov,
        cogs,
        shipping,
        cod_fee,
        return_loss,
        return_rate,
        orders,
        capacity,
        ad_budget,
        fixed_costs,
    )
    grid = sensitivity.sensitivity_grid(
        aov,
        cogs,
        shipping,
        cod_fee,
        return_loss,
        return_rate,
        orders,
        capacity,
        ad_budget,
        fixed_costs,
    )

    flags = _flags(
        request,
        aov,
        cogs,
        orders,
        served,
        ad_budget,
        capacity,
        net_margin_per_order,
        breakeven_orders_value,
        profit,
        ltv_capped,
        orders_to_target_value,
    )

    sources = {
        "engine:net_margin_per_order": source_ref("unit_economics", "net_margin"),
        "engine:cod_return_loss_per_order": source_ref("unit_economics", "return_loss_per_order"),
        "engine:breakeven_cpa": source_ref("breakeven", "breakeven_cpa"),
        "engine:breakeven_roas": source_ref("breakeven", "breakeven_roas"),
        "engine:monthly_net_profit": source_ref("monthly", "monthly_net_profit"),
        "engine:scenario_pessimistic": source_ref("scenarios", "three_scenarios"),
        "engine:scenario_base": source_ref("scenarios", "three_scenarios"),
        "engine:scenario_optimistic": source_ref("scenarios", "three_scenarios"),
        "engine:monthly_revenue": source_ref("monthly", "monthly_revenue"),
        "engine:delivered_orders": source_ref("monthly", "effective_orders"),
        "engine:contribution_margin_per_order": source_ref("unit_economics", "delivered_margin"),
        "engine:monthly_contribution_margin": source_ref("monthly", "monthly_contribution"),
        "engine:breakeven_orders": source_ref("breakeven", "breakeven_orders"),
        "engine:breakeven_revenue": source_ref("breakeven", "breakeven_revenue"),
        "engine:orders_to_target": source_ref("breakeven", "orders_to_target"),
        "engine:ltv": source_ref("unit_economics", "lifetime_value"),
        "engine:ltv_to_cac": source_ref("unit_economics", "lifetime_value"),
        "engine:cac_payback_orders": source_ref("unit_economics", "cac_payback_orders"),
        "engine:runway_months": source_ref("monthly", "runway_months"),
        "engine:capacity_utilisation": source_ref("monthly", "effective_orders"),
    }
    for i in range(len(grid)):
        sources[f"engine:sensitivity[{i}]"] = source_ref("sensitivity", "sensitivity_grid")

    cells = [
        FinancialSensitivityCell(
            avg_order_value_factor=q_ratio(aov_factor),
            monthly_orders_factor=q_ratio(orders_factor),
            monthly_net_profit=q_money(cell_profit),
        )
        for aov_factor, orders_factor, cell_profit in grid
    ]

    return EngineResult(
        currency=request.currency,
        net_margin_per_order=q_money(net_margin_per_order),
        cod_return_loss_per_order=q_money(loss),
        breakeven_cpa=q_money(breakeven_cpa_value),
        breakeven_roas=q_ratio(breakeven_roas_value),
        monthly_net_profit=q_money(profit),
        scenarios=FinancialScenarios(
            pessimistic=q_money(scenario_values["pessimistic"]),
            base=q_money(scenario_values["base"]),
            optimistic=q_money(scenario_values["optimistic"]),
        ),
        monthly_revenue=q_money(revenue),
        delivered_orders=q_money(delivered_orders),
        contribution_margin_per_order=q_money(margin),
        monthly_contribution_margin=q_money(contribution),
        breakeven_orders=(
            None if breakeven_orders_value is None else q_money(breakeven_orders_value)
        ),
        breakeven_revenue=(
            None if breakeven_revenue_value is None else q_money(breakeven_revenue_value)
        ),
        orders_to_target=(
            None if orders_to_target_value is None else q_money(orders_to_target_value)
        ),
        ltv=None if ltv_value is None else q_money(ltv_value),
        ltv_to_cac=None if ltv_to_cac_value is None else q_ratio(ltv_to_cac_value),
        cac_payback_orders=None if payback_value is None else q_money(payback_value),
        runway_months=None if runway is None else q_money(runway),
        capacity_utilisation=None if utilisation is None else q_ratio(utilisation),
        sensitivity=FinancialSensitivity(
            avg_order_value_factors=[q_ratio(f) for f in sensitivity.AOV_FACTORS],
            monthly_orders_factors=[q_ratio(f) for f in sensitivity.ORDERS_FACTORS],
            cells=cells,
        ),
        flags=flags,
        sources=sources,
        engine_version=ENGINE_VERSION,
    )
