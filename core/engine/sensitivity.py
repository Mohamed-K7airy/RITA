"""Two-axis sensitivity grid: monthly net profit over AOV and monthly orders."""

from __future__ import annotations

from decimal import Decimal

from core.engine.monthly import monthly_profit

AOV_FACTORS = (
    Decimal("0.8"),
    Decimal("0.9"),
    Decimal("1"),
    Decimal("1.1"),
    Decimal("1.2"),
)
ORDERS_FACTORS = (
    Decimal("0.8"),
    Decimal("0.9"),
    Decimal("1"),
    Decimal("1.1"),
    Decimal("1.2"),
)


def sensitivity_grid(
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
) -> list[tuple[Decimal, Decimal, Decimal]]:
    """Return (aov_factor, orders_factor, monthly_net_profit) for all 25 cells."""
    cells: list[tuple[Decimal, Decimal, Decimal]] = []
    for i in range(len(AOV_FACTORS)):
        for j in range(len(ORDERS_FACTORS)):
            aov_factor = AOV_FACTORS[i]
            orders_factor = ORDERS_FACTORS[j]
            profit = monthly_profit(
                aov * aov_factor,
                cogs,
                shipping,
                cod_fee,
                return_loss,
                cod_return_rate,
                orders * orders_factor,
                capacity,
                ad_budget,
                fixed_costs,
            )
            cells.append((aov_factor, orders_factor, profit))
    return cells
