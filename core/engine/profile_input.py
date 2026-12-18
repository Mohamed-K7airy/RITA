"""Turn a Living Business Profile snapshot into an EngineRequest.

The engine never invents an input. If a required canonical fact is missing it
raises `MissingEngineFactsError` listing the keys, so the caller can ask the
owner for them instead of guessing.
"""

from __future__ import annotations

from core.contracts.facts import BusinessProfileSnapshot, CanonicalFactKey
from core.engine.contracts import EngineRequest

REQUIRED_KEYS: tuple[CanonicalFactKey, ...] = (
    CanonicalFactKey.AVG_ORDER_VALUE,
    CanonicalFactKey.COGS_PER_ORDER,
    CanonicalFactKey.MONTHLY_ORDERS,
    CanonicalFactKey.MONTHLY_AD_BUDGET,
)


class MissingEngineFactsError(ValueError):
    """Raised when the profile does not carry the facts the engine needs."""

    def __init__(self, missing: list[str]) -> None:
        self.missing = missing
        super().__init__("missing canonical facts: " + ", ".join(missing))


def missing_facts(profile: BusinessProfileSnapshot) -> list[str]:
    """Canonical fact keys the engine cannot run without."""
    missing: list[str] = []
    for key in REQUIRED_KEYS:
        value = profile.get_numeric(key)
        if value is None:
            missing.append(key.value)
    return missing


def build_request(profile: BusinessProfileSnapshot) -> EngineRequest:
    """Build a validated request from the profile, or raise with what is missing."""
    missing = missing_facts(profile)
    if missing:
        raise MissingEngineFactsError(missing)

    shipping = profile.get_numeric(CanonicalFactKey.SHIPPING_COST_PER_ORDER, 0.0) or 0.0
    return EngineRequest(
        business_id=profile.business_id,
        currency=profile.currency,
        avg_order_value=profile.get_numeric(CanonicalFactKey.AVG_ORDER_VALUE) or 0.0,
        cogs_per_order=profile.get_numeric(CanonicalFactKey.COGS_PER_ORDER) or 0.0,
        shipping_cost_per_order=shipping,
        cod_fee_per_order=profile.get_numeric(CanonicalFactKey.COD_FEE_PER_ORDER, 0.0) or 0.0,
        cod_return_rate=profile.get_numeric(CanonicalFactKey.COD_RETURN_RATE, 0.0) or 0.0,
        return_shipping_loss=profile.get_numeric(CanonicalFactKey.RETURN_SHIPPING_LOSS, shipping)
        or 0.0,
        monthly_orders=profile.get_numeric(CanonicalFactKey.MONTHLY_ORDERS) or 0.0,
        monthly_ad_budget=profile.get_numeric(CanonicalFactKey.MONTHLY_AD_BUDGET) or 0.0,
        fixed_monthly_costs=profile.get_numeric(CanonicalFactKey.FIXED_MONTHLY_COSTS, 0.0) or 0.0,
        repeat_purchase_rate=profile.get_numeric(CanonicalFactKey.REPEAT_PURCHASE_RATE, 0.0) or 0.0,
        gross_margin_ratio=profile.get_numeric(CanonicalFactKey.GROSS_MARGIN_RATIO),
        blended_cac=profile.get_numeric(CanonicalFactKey.BLENDED_CAC),
        monthly_fulfilment_capacity=profile.get_numeric(
            CanonicalFactKey.MONTHLY_FULFILMENT_CAPACITY
        ),
        available_working_capital=profile.get_numeric(CanonicalFactKey.AVAILABLE_WORKING_CAPITAL),
        target_monthly_net_profit=profile.get_numeric(CanonicalFactKey.TARGET_MONTHLY_NET_PROFIT),
    )
