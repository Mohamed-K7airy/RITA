"""Monthly roll-up: volume after returns and capacity, revenue, profit, runway."""

from __future__ import annotations

from decimal import Decimal

from core.engine.unit_economics import net_margin


def effective_orders(orders: Decimal, capacity: Decimal | None) -> Decimal:
    """Orders the business can actually serve this month."""
    if capacity is None:
        return orders
    return min(orders, capacity)


def monthly_revenue(aov: Decimal, delivered_orders: Decimal) -> Decimal:
    """Revenue recognised on orders that were kept by the customer."""
    return aov * delivered_orders


def monthly_contribution(net_margin_per_order: Decimal, orders: Decimal) -> Decimal:
    """Contribution of every order placed this month, after COD returns."""
    return net_margin_per_order * orders


def monthly_net_profit(contribution: Decimal, ad_budget: Decimal, fixed_costs: Decimal) -> Decimal:
    """Monthly net profit after ad spend and fixed costs."""
    return contribution - ad_budget - fixed_costs


def monthly_profit(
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
) -> Decimal:
    """Monthly net profit for one set of inputs (used by scenarios and sensitivity)."""
    served = effective_orders(orders, capacity)
    margin = net_margin(aov, cogs, shipping, cod_fee, return_loss, cod_return_rate)
    return monthly_net_profit(monthly_contribution(margin, served), ad_budget, fixed_costs)


def runway_months(working_capital: Decimal | None, profit: Decimal) -> Decimal | None:
    """Months of cash left while the business loses money. None when profitable."""
    if working_capital is None or profit >= 0:
        return None
    return working_capital / -profit
