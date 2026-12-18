"""Multi-currency conversion: one rounding rule, no invented rate, no silent field."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest

from core.contracts.common import Currency
from core.contracts.financial import FinancialComputeRequest, FinancialComputeResult
from core.engine.currency import (
    MONEY_STEP,
    RATIO_STEP,
    UnknownResultFieldError,
    conversion_rounding_error,
    convert_request,
    convert_result,
)
from core.engine.fx import MissingRateError, StaticFXRateProvider

DAY = date(2026, 12, 16)
USD_TO_EGP = StaticFXRateProvider(
    {(Currency.USD, Currency.EGP): {DAY: Decimal("48.45")}},
    name="test-table",
)

RESULT_VALUES = {
    "currency": Currency.USD,
    "net_margin_per_order": 123.45,
    "cod_return_loss_per_order": 12.5,
    "breakeven_cpa": 210.0,
    "breakeven_roas": 3.1415,
    "monthly_net_profit": 5000.0,
    "monthly_revenue": 90000.0,
    "delivered_orders": 120.0,
    "contribution_margin_per_order": 160.0,
    "monthly_contribution_margin": 19200.0,
    "breakeven_revenue": 42000.0,
    "breakeven_orders": 260.0,
    "orders_to_target": 300.0,
    "ltv": 900.0,
    "ltv_to_cac": 4.5,
    "cac_payback_orders": 2.5,
    "runway_months": 6.0,
    "capacity_utilisation": 0.8,
    "scenarios": {"pessimistic": 1000.0, "base": 5000.0, "optimistic": 9000.0},
}


def make_result(**overrides: object) -> FinancialComputeResult:
    fields = FinancialComputeResult.model_fields
    known = {key: value for key, value in RESULT_VALUES.items() if key in fields}
    known.update(overrides)
    return FinancialComputeResult(**known)


def make_request(**overrides: object) -> FinancialComputeRequest:
    values = {
        "business_id": "biz_1",
        "currency": Currency.USD,
        "avg_order_value": 400.0,
        "cogs_per_order": 150.0,
        "shipping_cost_per_order": 30.0,
        "cod_fee_per_order": 10.0,
        "cod_return_rate": 0.2,
        "return_shipping_loss": 25.0,
        "monthly_orders": 300.0,
        "monthly_ad_budget": 20000.0,
        "fixed_monthly_costs": 15000.0,
        "repeat_purchase_rate": 0.3,
        "gross_margin_ratio": 0.6,
        "blended_cac": 60.0,
        "monthly_fulfilment_capacity": 400.0,
        "available_working_capital": 100000.0,
        "target_monthly_net_profit": 8000.0,
    }
    fields = FinancialComputeRequest.model_fields
    known = {key: value for key, value in values.items() if key in fields}
    known.update(overrides)
    return FinancialComputeRequest(**known)


def test_money_fields_are_converted_and_currency_is_set() -> None:
    converted = convert_result(make_result(), USD_TO_EGP, Currency.EGP, DAY)

    assert converted.currency == Currency.EGP
    assert converted.net_margin_per_order == pytest.approx(5981.15)  # 123.45 * 48.45
    assert converted.cod_return_loss_per_order == pytest.approx(605.63)  # 12.5 * 48.45
    assert converted.breakeven_cpa == pytest.approx(10174.5)
    assert converted.monthly_net_profit == pytest.approx(242250.0)


def test_ratios_multiples_and_counts_do_not_move() -> None:
    original = make_result()
    converted = convert_result(original, USD_TO_EGP, Currency.EGP, DAY)

    assert converted.breakeven_roas == original.breakeven_roas
    for name in ("delivered_orders", "breakeven_orders", "orders_to_target"):
        if name in FinancialComputeResult.model_fields:
            assert getattr(converted, name) == getattr(original, name)
    for name in ("ltv_to_cac", "cac_payback_orders", "runway_months", "capacity_utilisation"):
        if name in FinancialComputeResult.model_fields:
            assert getattr(converted, name) == getattr(original, name)


def test_scenarios_are_converted() -> None:
    converted = convert_result(make_result(), USD_TO_EGP, Currency.EGP, DAY)
    assert converted.scenarios.base == pytest.approx(242250.0)
    assert converted.scenarios.pessimistic == pytest.approx(48450.0)
    assert converted.scenarios.optimistic == pytest.approx(436050.0)


def test_sensitivity_grid_is_converted_and_its_factors_are_not() -> None:
    if "sensitivity" not in FinancialComputeResult.model_fields:
        pytest.skip("the installed contract has no sensitivity grid yet")

    from core.contracts.financial import FinancialSensitivity

    original = make_result(
        sensitivity=FinancialSensitivity(
            avg_order_value_factors=[0.8, 1.0],
            monthly_orders_factors=[0.9],
            cells=[
                {
                    "avg_order_value_factor": 0.8,
                    "monthly_orders_factor": 0.9,
                    "monthly_net_profit": 1000.0,
                }
            ],
        )
    )
    converted = convert_result(original, USD_TO_EGP, Currency.EGP, DAY)
    assert converted.sensitivity.cells[0].monthly_net_profit == pytest.approx(48450.0)
    assert converted.sensitivity.cells[0].avg_order_value_factor == 0.8


def test_absent_optional_numbers_stay_absent() -> None:
    if "breakeven_orders" not in FinancialComputeResult.model_fields:
        pytest.skip("the installed contract has no optional break-even order count")
    original = make_result(breakeven_orders=None)
    converted = convert_result(original, USD_TO_EGP, Currency.EGP, DAY)
    assert converted.breakeven_orders is None


def test_rounding_is_half_up_and_applied_once() -> None:
    provider = StaticFXRateProvider({(Currency.USD, Currency.EGP): {DAY: Decimal("1.5")}})
    converted = convert_result(
        make_result(net_margin_per_order=12.35),
        provider,
        Currency.EGP,
        DAY,
    )
    # 12.35 * 1.5 = 18.525 -> 18.53, not 18.52
    assert converted.net_margin_per_order == pytest.approx(18.53)


def test_conversion_error_is_within_half_a_minor_unit() -> None:
    original = make_result()
    errors = conversion_rounding_error(original, USD_TO_EGP, Currency.EGP, DAY)

    assert errors
    for name, delta in errors.items():
        assert abs(delta) <= MONEY_STEP / 2, f"{name} moved by {delta}"


def test_conversion_is_exact_when_the_amount_lands_on_a_whole_unit() -> None:
    provider = StaticFXRateProvider({(Currency.USD, Currency.EGP): {DAY: Decimal("2")}})
    errors = conversion_rounding_error(make_result(), provider, Currency.EGP, DAY)
    assert set(errors.values()) == {Decimal("0.00")}


def test_conversion_records_its_rate_in_sources() -> None:
    if "sources" not in FinancialComputeResult.model_fields:
        pytest.skip("the installed contract has no sources map yet")
    converted = convert_result(make_result(), USD_TO_EGP, Currency.EGP, DAY)
    source = converted.sources["fx:net_margin_per_order"]
    assert "48.45" in source
    assert "2026-12-16" in source
    assert "test-table" in source


def test_missing_rate_stops_the_conversion() -> None:
    provider = StaticFXRateProvider(
        {(Currency.USD, Currency.EGP): {date(2026, 12, 15): Decimal("48.1")}}
    )
    with pytest.raises(MissingRateError):
        convert_result(make_result(), provider, Currency.EGP, DAY)


def test_same_currency_returns_the_result_unchanged() -> None:
    original = make_result()
    assert convert_result(original, USD_TO_EGP, Currency.USD, DAY) is original


def test_unknown_numeric_field_is_refused_instead_of_guessed() -> None:
    class ExtendedResult(FinancialComputeResult):
        mystery_amount: float = 1.0

    extended = ExtendedResult(**make_result().model_dump(), mystery_amount=10.0)
    with pytest.raises(UnknownResultFieldError) as caught:
        convert_result(extended, USD_TO_EGP, Currency.EGP, DAY)
    assert caught.value.field_name == "mystery_amount"


def test_verified_number_pool_scales_with_the_rate() -> None:
    converted = convert_result(make_result(), USD_TO_EGP, Currency.EGP, DAY)
    pool = converted.verified_number_pool()
    assert pool["engine:net_margin_per_order"] == pytest.approx(5981.15)
    assert pool["engine:breakeven_roas"] == pytest.approx(3.1415)


def test_request_money_is_converted_and_counts_are_not() -> None:
    original = make_request()
    converted = convert_request(original, USD_TO_EGP, Currency.EGP, DAY)

    assert converted.currency == Currency.EGP
    assert converted.avg_order_value == pytest.approx(19380.0)
    assert converted.cogs_per_order == pytest.approx(7267.5)
    assert converted.monthly_orders == original.monthly_orders
    assert converted.cod_return_rate == original.cod_return_rate
    assert converted.business_id == original.business_id


def test_request_conversion_refuses_a_missing_rate() -> None:
    provider = StaticFXRateProvider({})
    with pytest.raises(MissingRateError):
        convert_request(make_request(), provider, Currency.EGP, DAY)


def test_rounding_constants_match_the_engine_rule_when_it_is_present() -> None:
    money = pytest.importorskip(
        "core.engine.money",
        reason="core/engine/money.py ships with the engine package",
    )
    assert money.MONEY_STEP == MONEY_STEP
    assert money.RATIO_STEP == RATIO_STEP
