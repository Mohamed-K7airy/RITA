"""Per-order economics: contribution margin, COD return loss, net margin, LTV.

All functions are pure and take `Decimal` values (see `core/engine/money.py`).
They do not know about the contract; `core/engine/engine.py` does that.
"""

from __future__ import annotations

from decimal import Decimal

# A repeat purchase rate of 1.0 would make LTV infinite, so it is capped here.
REPEAT_RATE_CAP = Decimal("0.95")


def delivered_margin(aov: Decimal, cogs: Decimal, shipping: Decimal, cod_fee: Decimal) -> Decimal:
    """Contribution margin of one delivered order, before ad spend and fixed costs."""
    return aov - cogs - shipping - cod_fee


def return_loss_per_order(
    shipping: Decimal, return_loss: Decimal, cod_return_rate: Decimal
) -> Decimal:
    """Expected shipping loss carried by one order placed, from returned COD orders."""
    return cod_return_rate * (shipping + return_loss)


def net_margin(
    aov: Decimal,
    cogs: Decimal,
    shipping: Decimal,
    cod_fee: Decimal,
    return_loss: Decimal,
    cod_return_rate: Decimal,
) -> Decimal:
    """Expected contribution of one order placed, after COD returns."""
    delivered_ratio = Decimal(1) - cod_return_rate
    margin = delivered_margin(aov, cogs, shipping, cod_fee)
    return delivered_ratio * margin - return_loss_per_order(shipping, return_loss, cod_return_rate)


def lifetime_value(
    delivered_margin_per_order: Decimal, repeat_purchase_rate: Decimal
) -> tuple[Decimal | None, bool]:
    """LTV from one customer's expected order count.

    Returns (ltv, capped). `capped` is True when the repeat rate was reduced to
    REPEAT_RATE_CAP, which the engine reports as a flag.
    """
    if delivered_margin_per_order <= 0:
        return None, False
    capped = min(repeat_purchase_rate, REPEAT_RATE_CAP)
    orders_per_customer = Decimal(1) / (Decimal(1) - capped)
    return delivered_margin_per_order * orders_per_customer, capped != repeat_purchase_rate


def cac_payback_orders(
    blended_cac: Decimal | None, delivered_margin_per_order: Decimal
) -> Decimal | None:
    """How many delivered orders a customer must make to repay their CAC."""
    if blended_cac is None or delivered_margin_per_order <= 0:
        return None
    return blended_cac / delivered_margin_per_order
