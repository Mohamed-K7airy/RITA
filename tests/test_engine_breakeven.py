"""Unit tests for core/engine/breakeven.py."""

from decimal import Decimal

from core.engine import breakeven


def d(x: str) -> Decimal:
    return Decimal(x)


def test_breakeven_cpa_equals_net_margin_per_order() -> None:
    assert breakeven.breakeven_cpa(d("170")) == d("170")


def test_breakeven_cpa_is_zero_when_the_unit_margin_is_negative() -> None:
    assert breakeven.breakeven_cpa(d("-20")) == d("0")


def test_breakeven_cpa_is_zero_at_a_zero_margin() -> None:
    assert breakeven.breakeven_cpa(d("0")) == d("0")


def test_breakeven_roas() -> None:
    assert breakeven.breakeven_roas(d("500"), d("170")) == d("500") / d("170")


def test_breakeven_roas_is_zero_without_a_positive_cpa() -> None:
    assert breakeven.breakeven_roas(d("500"), d("0")) == d("0")


def test_breakeven_orders_covers_fixed_costs() -> None:
    assert breakeven.breakeven_orders(d("8000"), d("170")) == d("8000") / d("170")


def test_breakeven_orders_is_zero_without_fixed_costs() -> None:
    assert breakeven.breakeven_orders(d("0"), d("170")) == d("0")


def test_breakeven_orders_is_none_when_unreachable() -> None:
    assert breakeven.breakeven_orders(d("8000"), d("-1")) is None


def test_breakeven_revenue_counts_only_delivered_orders() -> None:
    got = breakeven.breakeven_revenue(d("100"), d("500"), d("0.2"))
    assert got == d("40000")


def test_breakeven_revenue_is_none_when_orders_are_none() -> None:
    assert breakeven.breakeven_revenue(None, d("500"), d("0.2")) is None


def test_orders_to_target_includes_ad_budget_and_fixed_costs() -> None:
    got = breakeven.orders_to_target(d("10000"), d("5000"), d("8000"), d("170"))
    assert got == d("23000") / d("170")


def test_orders_to_target_is_none_without_a_target() -> None:
    assert breakeven.orders_to_target(None, d("5000"), d("8000"), d("170")) is None


def test_orders_to_target_is_none_when_unreachable() -> None:
    assert breakeven.orders_to_target(d("10000"), d("5000"), d("8000"), d("-1")) is None
