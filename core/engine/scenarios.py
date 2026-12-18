"""Three monthly scenarios: pessimistic, base, optimistic.

The rule is a decision of the engine owner, documented in core/engine/README.md.
"""

from __future__ import annotations

from decimal import Decimal

from core.engine.monthly import monthly_profit

PESSIMISTIC_ORDERS_FACTOR = Decimal("0.85")
PESSIMISTIC_RETURN_SHIFT = Decimal("0.05")
OPTIMISTIC_ORDERS_FACTOR = Decimal("1.15")
OPTIMISTIC_RETURN_SHIFT = Decimal("-0.05")


def _clamp_return_rate(value: Decimal) -> Decimal:
    if value < 0:
        return Decimal(0)
    if value > 1:
        return Decimal(1)
    return value


def three_scenarios(
    aov: Decimal,
    cogs: Decimal,
    shipping: Decimal,
    cod_fee: Decimal,
    return_loss: Decimal,
    cod_return_rate: Decimal,
    orders: Decimal,
    capacity: Decimal | None,
    ad_budget: Decimal,
    fixed_costs: Decimal,
) -> dict[str, Decimal]:
    """Monthly net profit under the three documented scenarios."""
    results: dict[str, Decimal] = {}
    steps = (
        ("pessimistic", PESSIMISTIC_ORDERS_FACTOR, PESSIMISTIC_RETURN_SHIFT),
        ("base", Decimal(1), Decimal(0)),
        ("optimistic", OPTIMISTIC_ORDERS_FACTOR, OPTIMISTIC_RETURN_SHIFT),
    )
    for name, orders_factor, return_shift in steps:
        results[name] = monthly_profit(
            aov,
            cogs,
            shipping,
            cod_fee,
            return_loss,
            _clamp_return_rate(cod_return_rate + return_shift),
            orders * orders_factor,
            capacity,
            ad_budget,
            fixed_costs,
        )
    return results
