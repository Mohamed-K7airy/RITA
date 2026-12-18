"""Convert a `FinancialComputeResult` into another currency (`core/engine`).

Owner: عمر حسين.

Money is `Decimal` from the moment it leaves the contract until it goes back
in. One rule, the same one `core/engine/money.py` applies: money and counts to
2 decimal places, ratios and multiples to 4, always ROUND_HALF_UP.

Each money field is converted with a single `Decimal` multiplication and a
single quantization, never rounded twice. That makes the conversion lossless
for any amount that lands on a whole minor unit, and otherwise moves it by at
most half a minor unit (0.005) in the target currency. `conversion_rounding_error`
returns that per-field difference so a test or a verifier can check the claim
instead of trusting it.

Nothing here invents a rate: the provider either has the pair for that exact
date or `MissingRateError` is raised (`core/engine/fx.py`).

The conversion also classifies every numeric field of the result. A numeric
field it does not recognise raises `UnknownResultFieldError` instead of being
copied across as if it were currency-free, so a field added to the contract
later cannot be converted silently wrong.
"""

from __future__ import annotations

from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from core.contracts.common import Currency
from core.contracts.financial import FinancialComputeRequest, FinancialComputeResult
from core.engine.fx import FXRate, FXRateProvider

CONVERSION_VERSION = "1.0.0"
MONEY_STEP = Decimal("0.01")
RATIO_STEP = Decimal("0.0001")

# Result fields that are money: they scale with the rate.
RESULT_MONEY_FIELDS: tuple[str, ...] = (
    "net_margin_per_order",
    "cod_return_loss_per_order",
    "breakeven_cpa",
    "monthly_net_profit",
    "monthly_revenue",
    "contribution_margin_per_order",
    "monthly_contribution_margin",
    "breakeven_revenue",
    "ltv",
)

# Result fields that are ratios, multiples or counts: a currency change leaves them alone.
RESULT_UNCHANGED_FIELDS: tuple[str, ...] = (
    "breakeven_roas",
    "delivered_orders",
    "breakeven_orders",
    "orders_to_target",
    "ltv_to_cac",
    "cac_payback_orders",
    "runway_months",
    "capacity_utilisation",
)

# Result fields that are neither money nor a number.
RESULT_OTHER_FIELDS: tuple[str, ...] = (
    "currency",
    "provenance_type",
    "flags",
    "sources",
    "engine_version",
)

SCENARIO_FIELDS: tuple[str, ...] = ("pessimistic", "base", "optimistic")

# Request fields that are money.
REQUEST_MONEY_FIELDS: tuple[str, ...] = (
    "avg_order_value",
    "cogs_per_order",
    "shipping_cost_per_order",
    "cod_fee_per_order",
    "return_shipping_loss",
    "monthly_ad_budget",
    "fixed_monthly_costs",
    "blended_cac",
    "available_working_capital",
    "target_monthly_net_profit",
)

# Request fields that are ratios, counts or identifiers.
REQUEST_OTHER_FIELDS: tuple[str, ...] = (
    "business_id",
    "currency",
    "cod_return_rate",
    "monthly_orders",
    "repeat_purchase_rate",
    "gross_margin_ratio",
    "monthly_fulfilment_capacity",
)


class UnknownResultFieldError(Exception):
    """A numeric field the converter cannot classify, so it refuses to guess."""

    def __init__(self, field_name: str, model: str) -> None:
        super().__init__(
            f"{model}.{field_name} is numeric but not classified as money, a ratio or a "
            "count. Add it to RESULT_MONEY_FIELDS or RESULT_UNCHANGED_FIELDS in "
            "core/engine/currency.py before converting."
        )
        self.field_name = field_name


def convert_result(
    result: FinancialComputeResult,
    provider: FXRateProvider,
    target: Currency,
    on: date,
) -> FinancialComputeResult:
    """Return the same result in `target` currency, converted on `on`."""
    if result.currency == target:
        return _rebuild(result, {})
    rate = provider.rate(result.currency, target, on)
    fields = type(result).model_fields
    merged: dict[str, Any] = result.model_dump()
    sources: dict[str, str] = dict(merged.get("sources") or {})

    for name in fields:
        value = getattr(result, name)
        if name in RESULT_MONEY_FIELDS:
            if value is not None:
                merged[name] = _convert_money(value, rate.rate)
                sources[f"fx:{name}"] = _fx_source(rate)
        elif name in RESULT_UNCHANGED_FIELDS:
            continue
        elif name == "scenarios" and value is not None:
            merged[name] = {
                field: _convert_money(getattr(value, field), rate.rate)
                for field in SCENARIO_FIELDS
            }
            for field in SCENARIO_FIELDS:
                sources[f"fx:scenarios.{field}"] = _fx_source(rate)
        elif name == "sensitivity" and value is not None:
            merged[name] = _convert_sensitivity(value, rate.rate)
            sources["fx:sensitivity"] = _fx_source(rate)
        elif name in RESULT_OTHER_FIELDS:
            continue
        elif _is_number(value):
            raise UnknownResultFieldError(name, type(result).__name__)

    merged["currency"] = target
    if "sources" in fields:
        merged["sources"] = sources
    return _rebuild(result, merged)


def convert_request(
    request: FinancialComputeRequest,
    provider: FXRateProvider,
    target: Currency,
    on: date,
) -> FinancialComputeRequest:
    """Return the same request in `target` currency, converted on `on`."""
    if request.currency == target:
        return _rebuild(request, {})
    rate = provider.rate(request.currency, target, on)
    merged: dict[str, Any] = request.model_dump()
    for name in type(request).model_fields:
        value = getattr(request, name)
        if name in REQUEST_MONEY_FIELDS:
            if value is not None:
                merged[name] = _convert_money(value, rate.rate)
        elif name in REQUEST_OTHER_FIELDS:
            continue
        elif _is_number(value):
            raise UnknownResultFieldError(name, type(request).__name__)
    merged["currency"] = target
    return _rebuild(request, merged)


def conversion_rounding_error(
    result: FinancialComputeResult,
    provider: FXRateProvider,
    target: Currency,
    on: date,
) -> dict[str, Decimal]:
    """Per-field difference between the exact product and the converted amount.

    Positive means the stored value is above the exact product, negative means
    below. Each entry is at most half a minor unit of the target currency,
    which is what "lossless within the rounding rule" means here.
    """
    rate = provider.rate(result.currency, target, on)
    errors: dict[str, Decimal] = {}
    for name in RESULT_MONEY_FIELDS:
        value = getattr(result, name, None)
        if value is not None:
            errors[name] = _rounding_error(value, rate.rate)
    scenarios = getattr(result, "scenarios", None)
    if scenarios is not None:
        for field in SCENARIO_FIELDS:
            errors[f"scenarios.{field}"] = _rounding_error(getattr(scenarios, field), rate.rate)
    return errors


def _convert_money(amount: float, rate: Decimal) -> float:
    return float((Decimal(str(amount)) * rate).quantize(MONEY_STEP, rounding=ROUND_HALF_UP))


def _rounding_error(amount: float, rate: Decimal) -> Decimal:
    exact = Decimal(str(amount)) * rate
    stored = exact.quantize(MONEY_STEP, rounding=ROUND_HALF_UP)
    return stored - exact


def _convert_sensitivity(sensitivity: Any, rate: Decimal) -> dict[str, Any]:
    merged = sensitivity.model_dump()
    merged["cells"] = [
        {**cell, "monthly_net_profit": _convert_money(cell["monthly_net_profit"], rate)}
        for cell in merged.get("cells", [])
    ]
    return merged


def _fx_source(rate: FXRate) -> str:
    return (
        f"core.engine.currency:convert_result@{CONVERSION_VERSION} "
        f"(1 {rate.base} = {rate.rate} {rate.quote} on {rate.as_of.isoformat()}, "
        f"provider {rate.provider})"
    )


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _rebuild(model: Any, update: dict[str, Any]) -> Any:
    if not update:
        return model
    merged = model.model_dump()
    merged.update(update)
    return type(model)(**merged)
