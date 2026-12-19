"""HMAC-signed OR Contract v1 Bridge (`apps/api/or_bridge.py`).

Bridges `Rita-Backend` (`src/core/orBridge/*`, `src/services/integrations/orClient.js`)
directly to the real deterministic Python Operations Research solvers in `core/optimization`.
"""

from __future__ import annotations

import hashlib
import hmac
import time
from typing import Any

from core.contracts.common import Currency
from core.contracts.optimization import (
    BudgetAllocationRequest,
    ChannelSpec,
    InventoryCashflowRequest,
    InventorySKUSpec,
    OptimizationModelName,
    OptimizationResult,
    OptimizationStatus,
    PricingCandidateOffer,
    PricingProductMixRequest,
    ResponseSegment,
    SalesCapacityRequest,
    SalesTaskSegment,
)
from core.optimization.registry import OptimizationRegistry

OR_CONTRACT_VERSION = "1.0"
OR_MODEL_VERSION = "1.0.0"
MAX_TIMESTAMP_SKEW_SECONDS = 60


def compute_or_signature(*, timestamp: str, raw_body: bytes, secret: str) -> str:
    """Compute HMAC-SHA256 signature matching `Rita-Backend/src/core/orBridge/signer.js`."""
    payload = f"{timestamp}.".encode() + raw_body
    return hmac.new(secret.encode("utf-8"), payload, hashlib.sha256).hexdigest()


def verify_or_signature(
    *,
    timestamp: str | None,
    signature: str | None,
    raw_body: bytes,
    secret: str,
    now_seconds: float | None = None,
) -> bool:
    """Constant-time verification of `X-Timestamp` and `X-Signature` headers."""
    if not timestamp or not signature or not secret:
        return False
    try:
        ts_num = float(timestamp)
    except ValueError:
        return False
    current = time.time() if now_seconds is None else now_seconds
    if abs(current - ts_num) > MAX_TIMESTAMP_SKEW_SECONDS:
        return False
    expected = compute_or_signature(timestamp=str(timestamp), raw_body=raw_body, secret=secret)
    if len(signature) != len(expected):
        return False
    return hmac.compare_digest(signature.lower(), expected.lower())


def _fmt_dec(value: float) -> str:
    return f"{float(value):.2f}"


def _map_status(status: OptimizationStatus) -> str:
    if status == OptimizationStatus.INFEASIBLE_RELAXED:
        return "RELAXED"
    return status.value


def _build_budget_segments(
    raw_segments: list[dict[str, Any]],
    max_spend: float,
) -> list[ResponseSegment]:
    """Convert Node cumulative `{upTo, marginalReturn}` segments to Python incremental widths."""
    segments: list[ResponseSegment] = []
    prev_up_to = 0.0
    prev_rate = float("inf")

    for raw in raw_segments:
        up_to = float(raw.get("upTo", 0.0))
        rate = max(0.0, float(raw.get("marginalReturn", 2.0)))
        width = up_to - prev_up_to
        if width <= 1e-9:
            continue
        # Enforce diminishing-returns concavity required by strict ChannelSpec
        clamped_rate = min(rate, prev_rate)
        segments.append(
            ResponseSegment(max_spend=width, marginal_orders_per_currency=clamped_rate)
        )
        prev_up_to = up_to
        prev_rate = clamped_rate

    if not segments:
        segments.append(
            ResponseSegment(max_spend=max(max_spend, 1.0), marginal_orders_per_currency=2.0)
        )
    elif prev_up_to + 1e-6 < max_spend:
        tail_rate = min(prev_rate, segments[-1].marginal_orders_per_currency)
        segments.append(
            ResponseSegment(
                max_spend=max_spend - prev_up_to,
                marginal_orders_per_currency=max(0.0, tail_rate),
            )
        )
    return segments


def _solve_budget_v1(
    registry: OptimizationRegistry,
    request_id: str,
    inputs: dict[str, Any],
    time_limit_ms: int,
) -> dict[str, Any]:
    total_budget = max(0.0, float(inputs.get("totalBudget", 0.0)))
    raw_channels = inputs.get("channels") or []
    channels: list[ChannelSpec] = []

    for idx, ch in enumerate(raw_channels):
        key = str(ch.get("channelKey") or f"channel_{idx}")
        current_spend = max(0.0, float(ch.get("currentSpend", 0.0)))
        min_spend = max(0.0, float(ch.get("minSpend", 0.0)))
        raw_max = ch.get("maxSpend")
        max_spend = (
            float(raw_max)
            if raw_max is not None
            else max(total_budget, min_spend, current_spend, 1.0)
        )
        max_spend = max(max_spend, min_spend, 1.0)
        segments = _build_budget_segments(ch.get("segments") or [], max_spend)
        channels.append(
            ChannelSpec(
                channel_id=key,
                current_spend=min(current_spend, max_spend),
                min_spend=min_spend,
                max_spend=max_spend,
                net_margin_per_order=1.0,
                response_segments=segments,
            )
        )

    req = BudgetAllocationRequest(
        business_id=f"bridge_{request_id}",
        currency=Currency.EGP,
        total_budget_max=total_budget,
        channels=channels,
        time_limit_ms=min(max(time_limit_ms, 10), 2000),
    )
    res: OptimizationResult = registry.solve(OptimizationModelName.BUDGET_ALLOCATION, req)

    allocations = [
        {
            "channelKey": a.channel_id,
            "recommendedSpend": _fmt_dec(a.optimal_spend),
            "expectedReturn": _fmt_dec(a.expected_orders_optimal),
        }
        for a in res.allocations
    ]
    total_allocated = sum(a.optimal_spend for a in res.allocations)
    return _format_v1_envelope(
        request_id=request_id,
        result=res,
        solution={
            "allocations": allocations,
            "totalAllocated": _fmt_dec(total_allocated),
        }
        if res.status in (OptimizationStatus.OPTIMAL, OptimizationStatus.FEASIBLE)
        or res.allocations
        else None,
    )


def _solve_inventory_v1(
    registry: OptimizationRegistry,
    request_id: str,
    inputs: dict[str, Any],
    time_limit_ms: int,
) -> dict[str, Any]:
    working_cap = max(0.01, float(inputs.get("availableWorkingCapital", 0.0)))
    raw_skus = inputs.get("skus") or []
    skus: list[InventorySKUSpec] = []
    unit_cost_by_sku: dict[str, float] = {}

    for idx, s in enumerate(raw_skus):
        sku_id = str(s.get("sku") or f"SKU-{idx}")
        unit_cost = max(0.01, float(s.get("unitCost", 1.0)))
        unit_margin = max(0.01, float(s.get("unitMargin", 1.0)))
        moq = max(0, int(s.get("supplierMoq", 0)))
        max_demand = max(1, int(s.get("maxDemandUnits", 100)))
        on_hand = max(0, int(s.get("onHand", 0)))
        max_order = max(max_demand, moq, 1)
        unit_cost_by_sku[sku_id] = unit_cost
        skus.append(
            InventorySKUSpec(
                sku_id=sku_id,
                unit_purchase_cost=unit_cost,
                unit_contribution_margin=unit_margin,
                supplier_moq=moq,
                max_order_qty=max_order,
                current_stock=on_hand,
                expected_demand=float(max_demand),
            )
        )

    req = InventoryCashflowRequest(
        business_id=f"bridge_{request_id}",
        currency=Currency.EGP,
        working_capital_limit=working_cap,
        skus=skus,
        time_limit_ms=min(max(time_limit_ms, 10), 2000),
    )
    res = registry.solve(OptimizationModelName.INVENTORY_CASHFLOW, req)

    orders = []
    total_cost = 0.0
    for s in skus:
        qty = int(round(res.decision_variables.get(f"order_qty:{s.sku_id}", 0.0)))
        cost = qty * unit_cost_by_sku[s.sku_id]
        total_cost += cost
        orders.append(
            {
                "sku": s.sku_id,
                "orderQty": qty,
                "orderCost": _fmt_dec(cost),
            }
        )

    return _format_v1_envelope(
        request_id=request_id,
        result=res,
        solution={
            "orders": orders,
            "totalOrderCost": _fmt_dec(total_cost),
        },
    )


def _solve_pricing_v1(
    registry: OptimizationRegistry,
    request_id: str,
    inputs: dict[str, Any],
    time_limit_ms: int,
) -> dict[str, Any]:
    raw_skus = inputs.get("skus") or []
    offers: list[PricingCandidateOffer] = []
    offer_price_by_id: dict[str, tuple[str, float]] = {}
    fallback_price_by_sku: dict[str, float] = {}

    for idx, s in enumerate(raw_skus):
        sku_id = str(s.get("sku") or f"SKU-{idx}")
        unit_cost = max(0.0, float(s.get("unitCost", 0.0)))
        current_price = max(unit_cost + 0.01, float(s.get("currentPrice", unit_cost + 1.0)))
        min_price = max(unit_cost + 0.01, float(s.get("minPrice", current_price)))
        max_price = max(min_price, float(s.get("maxPrice", current_price * 1.25)))
        ret_rate = min(1.0, max(0.0, float(s.get("expectedReturnRate", 0.0))))
        fallback_price_by_sku[sku_id] = current_price

        tier_specs = [
            ("low", min_price, 115.0, False),
            ("base", min(max(current_price, min_price), max_price), 100.0, True),
            ("high", max_price, 82.0, False),
        ]
        seen_prices: set[float] = set()
        for suffix, price, demand, is_curr in tier_specs:
            rounded = round(price, 2)
            if rounded in seen_prices and not is_curr:
                continue
            seen_prices.add(rounded)
            offer_id = f"{sku_id}__{suffix}"
            offer_price_by_id[offer_id] = (sku_id, rounded)
            offers.append(
                PricingCandidateOffer(
                    offer_id=offer_id,
                    sku_id=sku_id,
                    selling_price=rounded,
                    unit_cost=unit_cost,
                    expected_return_rate=ret_rate,
                    expected_monthly_demand=demand,
                    is_current_offer=is_curr,
                )
            )

    req = PricingProductMixRequest(
        business_id=f"bridge_{request_id}",
        currency=Currency.EGP,
        min_gross_margin_ratio=0.05,
        candidate_offers=offers,
        time_limit_ms=min(max(time_limit_ms, 10), 2000),
    )
    res = registry.solve(OptimizationModelName.PRICING_PRODUCT_MIX, req)

    chosen_by_sku: dict[str, float] = {}
    for offer_id, (sku_id, price) in offer_price_by_id.items():
        if res.decision_variables.get(f"active:{offer_id}", 0.0) >= 0.5:
            chosen_by_sku[sku_id] = price

    items = [
        {
            "sku": str(s.get("sku") or f"SKU-{idx}"),
            "recommendedPrice": _fmt_dec(
                chosen_by_sku.get(
                    str(s.get("sku") or f"SKU-{idx}"),
                    fallback_price_by_sku[str(s.get("sku") or f"SKU-{idx}")],
                )
            ),
        }
        for idx, s in enumerate(raw_skus)
    ]
    return _format_v1_envelope(
        request_id=request_id,
        result=res,
        solution={"items": items},
    )


def _solve_sales_capacity_v1(
    registry: OptimizationRegistry,
    request_id: str,
    inputs: dict[str, Any],
    time_limit_ms: int,
) -> dict[str, Any]:
    max_hours = max(0.01, float(inputs.get("maxCapacityHours", 40.0)))
    raw_channels = inputs.get("channels") or []
    if not raw_channels:
        return {
            "contractVersion": OR_CONTRACT_VERSION,
            "requestId": request_id,
            "modelVersion": OR_MODEL_VERSION,
            "status": "OPTIMAL",
            "objective": {"current": "0.00", "optimal": "0.00", "upliftPct": "0.00"},
            "solution": {"assignments": []},
            "shadowPrices": [],
            "bindingConstraints": [],
            "relaxation": None,
            "diagnostics": {"solver": "scipy_highs", "solveTimeMs": 0.1},
            "errors": [],
        }

    tasks: list[SalesTaskSegment] = []
    for idx, ch in enumerate(raw_channels):
        task_id = str(ch.get("taskId") or ch.get("channelKey") or f"task_{idx}")
        min_h = max(0.0, float(ch.get("minHours", 0.0)))
        max_h = max(min_h, float(ch.get("maxHours", max_hours)), 0.1)
        curr_h = min(max_h, max(0.0, float(ch.get("currentHours", 0.0))))
        margin_h = max(0.0, float(ch.get("marginPerHour", ch.get("expectedMarginPerHour", 10.0))))
        tasks.append(
            SalesTaskSegment(
                task_id=task_id,
                current_weekly_hours=curr_h,
                min_weekly_hours=min_h,
                max_weekly_hours=max_h,
                expected_realized_margin_per_hour=margin_h,
            )
        )

    req = SalesCapacityRequest(
        business_id=f"bridge_{request_id}",
        currency=Currency.EGP,
        total_weekly_hours=max_hours,
        tasks=tasks,
        time_limit_ms=min(max(time_limit_ms, 10), 2000),
    )
    res = registry.solve(OptimizationModelName.SALES_CAPACITY, req)

    assignments = [
        {
            "taskId": t.task_id,
            "hours": _fmt_dec(res.decision_variables.get(f"hours:{t.task_id}", 0.0)),
        }
        for t in tasks
    ]
    return _format_v1_envelope(
        request_id=request_id,
        result=res,
        solution={"assignments": assignments},
    )


def _format_v1_envelope(
    *,
    request_id: str,
    result: OptimizationResult,
    solution: dict[str, Any] | None,
) -> dict[str, Any]:
    relaxation_dict: dict[str, Any] | None = None
    if result.relaxation_report is not None:
        relaxation_dict = result.relaxation_report.model_dump(mode="json")

    return {
        "contractVersion": OR_CONTRACT_VERSION,
        "requestId": request_id,
        "modelVersion": OR_MODEL_VERSION,
        "status": _map_status(result.status),
        "objective": {
            "current": _fmt_dec(result.baseline_objective),
            "optimal": _fmt_dec(result.optimal_objective),
            "upliftPct": _fmt_dec(result.objective_uplift_pct),
        },
        "solution": solution,
        "shadowPrices": [
            {
                "constraint": sp.constraint_name,
                "value": _fmt_dec(sp.dual_value),
            }
            for sp in result.shadow_prices
        ],
        "bindingConstraints": list(result.binding_constraints),
        "relaxation": relaxation_dict,
        "diagnostics": {
            "solver": result.solver_backend,
            "solveTimeMs": round(float(result.solve_time_ms), 2),
        },
        "errors": [],
    }


def solve_or_bridge_v1(
    *,
    registry: OptimizationRegistry,
    request_id: str,
    model: str,
    inputs: dict[str, Any],
    options: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Dispatch a Rita-Backend v1 OR payload to the corresponding Python solver."""
    opts = options or {}
    time_limit_ms = int(opts.get("timeLimitMs", 1500))

    if model == OptimizationModelName.BUDGET_ALLOCATION.value:
        return _solve_budget_v1(registry, request_id, inputs, time_limit_ms)
    if model == OptimizationModelName.INVENTORY_CASHFLOW.value:
        return _solve_inventory_v1(registry, request_id, inputs, time_limit_ms)
    if model == OptimizationModelName.PRICING_PRODUCT_MIX.value:
        return _solve_pricing_v1(registry, request_id, inputs, time_limit_ms)
    if model == OptimizationModelName.SALES_CAPACITY.value:
        return _solve_sales_capacity_v1(registry, request_id, inputs, time_limit_ms)
    raise ValueError(f"Unsupported OR model: {model}")
