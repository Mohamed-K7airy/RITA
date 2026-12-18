"""The engine's one rounding rule.

The contract types money as `float`, so every incoming float is converted with
`Decimal(str(x))` and stays `Decimal` until the result is assembled. Rounding
happens in exactly two places below: money and counts to 2 decimal places,
ratios and multiples to 4, always ROUND_HALF_UP. No other module in
`core/engine` rounds.
"""

from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal

MONEY_STEP = Decimal("0.01")
RATIO_STEP = Decimal("0.0001")


def to_decimal(value: float | int | str | Decimal) -> Decimal:
    """Convert a contract float to Decimal without binary float noise."""
    if isinstance(value, Decimal):
        return value
    return Decimal(str(value))


def q_money(value: Decimal) -> float:
    """Quantize money or a count to 2 decimal places, half up."""
    return float(value.quantize(MONEY_STEP, rounding=ROUND_HALF_UP))


def q_ratio(value: Decimal) -> float:
    """Quantize a ratio or a multiple (ROAS, LTV:CAC) to 4 decimal places."""
    return float(value.quantize(RATIO_STEP, rounding=ROUND_HALF_UP))
