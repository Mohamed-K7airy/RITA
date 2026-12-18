"""Unit tests for core/engine/scenarios.py."""

from decimal import Decimal

from core.engine import scenarios


def d(x: str) -> Decimal:
    return Decimal(x)


def run(return_rate: str, orders: str = "100", capacity: Decimal | None = None) -> dict:
    return scenarios.three_scenarios(
        d("500"),
        d("200"),
        d("50"),
        d("10"),
        d("60"),
        d(return_rate),
        d(orders),
        capacity,
        d("5000"),
        d("8000"),
    )


def test_scenarios_are_ordered() -> None:
    got = run("0.2")
    assert got["pessimistic"] < got["base"] < got["optimistic"]


def test_base_scenario_matches_the_plain_monthly_profit() -> None:
    # net margin 170 per order * 100 orders - 5000 ad - 8000 fixed
    assert run("0.2")["base"] == d("4000.0")


def test_pessimistic_scenario_uses_85_percent_orders_and_plus_5pp_returns() -> None:
    # margin at 25% returns = 0.75*240 - 0.25*110 = 152.5 ; 152.5*85 - 13000
    assert run("0.2")["pessimistic"] == d("-37.5")


def test_optimistic_scenario_uses_115_percent_orders_and_minus_5pp_returns() -> None:
    # margin at 15% returns = 0.85*240 - 0.15*110 = 187.5 ; 187.5*115 - 13000
    assert run("0.2")["optimistic"] == d("8562.5")


def test_pessimistic_return_rate_is_clamped_at_one() -> None:
    # rate 1 + 5pp stays at 1, so the pessimistic margin is the base margin at 85 orders
    got = run("1")
    assert got["pessimistic"] == d("-110") * d("85") - d("13000")


def test_optimistic_return_rate_is_clamped_at_zero() -> None:
    # rate 0 - 5pp stays at 0, so the optimistic margin is the base margin at 115 orders
    got = run("0")
    assert got["optimistic"] == d("240") * d("115") - d("13000")


def test_capacity_caps_every_scenario() -> None:
    capped = run("0.2", orders="1000", capacity=d("50"))
    assert capped["pessimistic"] == d("152.5") * d("50") - d("13000")
    assert capped["base"] == d("170") * d("50") - d("13000")
    assert capped["optimistic"] == d("187.5") * d("50") - d("13000")
