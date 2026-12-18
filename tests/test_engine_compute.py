"""End-to-end tests for core/engine/engine.py."""

from decimal import Decimal

from core.contracts.financial import FinancialComputeRequest, FinancialComputeResult
from core.engine import ENGINE_VERSION, EngineRequest, EngineResult, compute
from core.engine.money import q_money, q_ratio


def base_request(**overrides) -> EngineRequest:
    values = dict(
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
    values.update(overrides)
    return EngineRequest(**values)


def test_a_plain_contract_request_still_runs() -> None:
    plain = FinancialComputeRequest(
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
    result = compute(plain)
    assert isinstance(result, FinancialComputeResult)
    assert isinstance(result, EngineResult)
    assert result.net_margin_per_order == 170.0
    assert result.ltv == 240.0
    assert result.capacity_utilisation is None
    assert "engine:net_margin_per_order" in result.verified_number_pool()


def test_worked_example() -> None:
    result = compute(base_request())
    assert result.net_margin_per_order == 170.0
    assert result.cod_return_loss_per_order == 22.0
    assert result.breakeven_cpa == 170.0
    assert result.breakeven_roas == 2.9412
    assert result.monthly_net_profit == 4000.0
    assert result.monthly_revenue == 40000.0
    assert result.delivered_orders == 80.0
    assert result.contribution_margin_per_order == 240.0
    assert result.monthly_contribution_margin == 17000.0
    assert result.breakeven_orders == 47.06
    assert result.breakeven_revenue == 18823.53
    assert result.scenarios.base == 4000.0
    assert result.scenarios.pessimistic == -37.5
    assert result.scenarios.optimistic == 8562.5
    assert result.engine_version == ENGINE_VERSION


def test_zero_orders() -> None:
    result = compute(base_request(monthly_orders=0.0))
    assert result.monthly_revenue == 0.0
    assert result.delivered_orders == 0.0
    assert result.monthly_contribution_margin == 0.0
    assert result.monthly_net_profit == -13000.0
    assert "zero_orders" in result.flags
    assert result.net_margin_per_order == 170.0


def test_zero_ad_budget() -> None:
    result = compute(base_request(monthly_ad_budget=0.0))
    assert result.monthly_net_profit == 9000.0
    assert "no_ad_budget" in result.flags
    assert result.breakeven_cpa == 170.0


def test_negative_margin_has_no_break_even() -> None:
    result = compute(base_request(avg_order_value=100.0, cogs_per_order=200.0))
    assert result.net_margin_per_order < 0
    assert result.breakeven_cpa == 0.0
    assert result.breakeven_roas == 0.0
    assert result.breakeven_orders is None
    assert result.breakeven_revenue is None
    assert "negative_unit_margin" in result.flags
    assert "breakeven_unreachable" in result.flags


def test_zero_return_rate_keeps_every_order() -> None:
    result = compute(base_request(cod_return_rate=0.0))
    assert result.cod_return_loss_per_order == 0.0
    assert result.delivered_orders == 100.0
    assert result.net_margin_per_order == 240.0
    assert result.monthly_revenue == 50000.0


def test_full_return_rate_returns_every_order() -> None:
    result = compute(base_request(cod_return_rate=1.0))
    assert result.delivered_orders == 0.0
    assert result.monthly_revenue == 0.0
    assert result.net_margin_per_order == -110.0
    assert result.cod_return_loss_per_order == 110.0
    assert "all_orders_returned" in result.flags


def test_capacity_caps_the_served_volume() -> None:
    result = compute(base_request(monthly_orders=1000.0, monthly_fulfilment_capacity=400.0))
    assert result.delivered_orders == 320.0
    assert result.capacity_utilisation == 1.0
    assert "capacity_constrained" in result.flags
    assert result.monthly_net_profit == 170.0 * 400 - 5000 - 8000


def test_capacity_above_demand_changes_nothing() -> None:
    result = compute(base_request(monthly_fulfilment_capacity=500.0))
    assert result.monthly_net_profit == 4000.0
    assert result.capacity_utilisation == 0.2
    assert "capacity_constrained" not in result.flags


def test_runway_when_losing_money() -> None:
    result = compute(
        base_request(monthly_ad_budget=20000.0, available_working_capital=100000.0)
    )
    assert result.monthly_net_profit == -11000.0
    assert result.runway_months == 9.09
    assert "cashflow_positive" not in result.flags


def test_no_runway_when_profitable() -> None:
    result = compute(base_request(available_working_capital=100000.0))
    assert result.runway_months is None
    assert "cashflow_positive" in result.flags


def test_ltv_without_a_repeat_rate_is_one_order() -> None:
    plain = compute(base_request())
    assert plain.ltv == 240.0
    assert plain.ltv_to_cac is None
    assert plain.cac_payback_orders is None

    result = compute(base_request(repeat_purchase_rate=0.3, blended_cac=150.0))
    assert result.ltv == 342.86
    assert result.ltv_to_cac == 2.2857
    assert result.cac_payback_orders == 0.63


def test_repeat_rate_of_one_is_capped_and_flagged() -> None:
    result = compute(base_request(repeat_purchase_rate=1.0))
    assert result.ltv == 4800.0
    assert "repeat_rate_capped" in result.flags


def test_orders_to_target() -> None:
    result = compute(base_request(target_monthly_net_profit=10000.0))
    assert result.orders_to_target == 135.29


def test_gross_margin_mismatch_is_flagged() -> None:
    matching = compute(base_request(gross_margin_ratio=0.6))
    assert "gross_margin_mismatch" not in matching.flags
    mismatched = compute(base_request(gross_margin_ratio=0.4))
    assert "gross_margin_mismatch" in mismatched.flags


def test_sensitivity_grid_is_returned() -> None:
    result = compute(base_request())
    assert result.sensitivity is not None
    assert len(result.sensitivity.cells) == 25
    assert result.sensitivity.avg_order_value_factors == [0.8, 0.9, 1.0, 1.1, 1.2]
    assert result.sensitivity.monthly_orders_factors == [0.8, 0.9, 1.0, 1.1, 1.2]
    center = [
        c
        for c in result.sensitivity.cells
        if c.avg_order_value_factor == 1.0 and c.monthly_orders_factor == 1.0
    ]
    assert center[0].monthly_net_profit == result.monthly_net_profit


def test_every_money_field_is_rounded_to_two_places() -> None:
    result = compute(base_request(avg_order_value=333.33, cogs_per_order=111.11))
    for value in (
        result.net_margin_per_order,
        result.cod_return_loss_per_order,
        result.breakeven_cpa,
        result.monthly_net_profit,
        result.monthly_revenue,
        result.monthly_contribution_margin,
        result.contribution_margin_per_order,
    ):
        assert round(value, 2) == value


def test_ratio_fields_are_rounded_to_four_places() -> None:
    result = compute(base_request())
    assert round(result.breakeven_roas, 4) == result.breakeven_roas


def test_compute_is_deterministic() -> None:
    first = compute(base_request())
    second = compute(base_request())
    assert first.model_dump() == second.model_dump()


def test_every_verified_number_carries_a_source() -> None:
    result = compute(base_request(repeat_purchase_rate=0.3, blended_cac=150.0))
    pool = result.verified_number_pool()
    assert pool
    for key in pool:
        assert key in result.sources, key
        assert result.sources[key].startswith("core.engine.")
        assert result.sources[key].endswith("@" + ENGINE_VERSION)


def test_verified_number_pool_skips_undefined_numbers() -> None:
    result = compute(base_request())
    pool = result.verified_number_pool()
    assert "engine:ltv" in pool
    assert "engine:ltv_to_cac" not in pool
    assert "engine:breakeven_orders" in pool
    negative = compute(base_request(avg_order_value=100.0, cogs_per_order=200.0))
    assert "engine:breakeven_orders" not in negative.verified_number_pool()


def test_rounding_helpers_round_half_up() -> None:
    assert q_money(Decimal("1.005")) == 1.01
    assert q_money(Decimal("1.004")) == 1.0
    assert q_ratio(Decimal("2.94117647")) == 2.9412
