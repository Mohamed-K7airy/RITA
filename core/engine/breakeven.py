"""Break-even and target volume.

Break-even here means zero monthly net profit with no paid ad spend: the volume
that covers fixed costs on its own. With a paid budget the volume needed is
higher, and `orders_to_target` answers that question directly.
"""

from __future__ import annotations

from decimal import Decimal


def breakeven_cpa(net_margin_per_order: Decimal) -> Decimal:
    """Highest CAC that still leaves a positive unit margin. 0 when it is negative."""
    if net_margin_per_order <= 0:
        return Decimal(0)
    return net_margin_per_order


def breakeven_roas(aov: Decimal, breakeven_cpa_value: Decimal) -> Decimal:
    """Revenue per unit of ad spend at break-even. 0 when no positive CPA breaks even."""
    if breakeven_cpa_value <= 0:
        return Decimal(0)
    return aov / breakeven_cpa_value


def breakeven_orders(fixed_costs: Decimal, net_margin_per_order: Decimal) -> Decimal | None:
    """Orders per month that cover fixed costs with no ad spend. None if unreachable."""
    if net_margin_per_order <= 0:
        return None
    return fixed_costs / net_margin_per_order


def breakeven_revenue(
    breakeven_orders_value: Decimal | None, aov: Decimal, cod_return_rate: Decimal
) -> Decimal | None:
    """Revenue those break-even orders recognise after returns."""
    if breakeven_orders_value is None:
        return None
    delivered_ratio = Decimal(1) - cod_return_rate
    return breakeven_orders_value * aov * delivered_ratio


def orders_to_target(
    target_profit: Decimal | None,
    ad_budget: Decimal,
    fixed_costs: Decimal,
    net_margin_per_order: Decimal,
) -> Decimal | None:
    """Orders per month needed to hit the owner's target net profit. None if unreachable."""
    if target_profit is None or net_margin_per_order <= 0:
        return None
    return (target_profit + ad_budget + fixed_costs) / net_margin_per_order
