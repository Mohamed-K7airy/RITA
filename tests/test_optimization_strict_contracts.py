"""Strict request validation at every model boundary, plus the single JSON adapter."""

from __future__ import annotations

from collections.abc import Callable

import pytest
from pydantic import ValidationError

from core.contracts import (
    BudgetAllocationRequest,
    ChannelSpec,
    Currency,
    InventoryCashflowRequest,
    InventorySKUSpec,
    OptimizationModelName,
    PricingCandidateOffer,
    PricingProductMixRequest,
    ResponseSegment,
    SalesCapacityRequest,
    SalesTaskSegment,
    parse_optimization_request,
)
from core.optimization import (
    BudgetAllocationSolver,
    InventoryCashflowSolver,
    PricingProductMixSolver,
    SalesCapacitySolver,
)


def _budget_request(**overrides: object) -> BudgetAllocationRequest:
    payload: dict[str, object] = {
        "business_id": "biz_budget",
        "currency": Currency.USD,
        "total_budget_max": 3000.0,
        "channels": [
            ChannelSpec(
                channel_id="search",
                current_spend=500.0,
                min_spend=0.0,
                max_spend=2000.0,
                net_margin_per_order=20.0,
                response_segments=[
                    ResponseSegment(max_spend=1000.0, marginal_orders_per_currency=0.08),
                    ResponseSegment(max_spend=1000.0, marginal_orders_per_currency=0.04),
                ],
            )
        ],
    }
    payload.update(overrides)
    return BudgetAllocationRequest(**payload)  # type: ignore[arg-type]


def _pricing_request(**overrides: object) -> PricingProductMixRequest:
    payload: dict[str, object] = {
        "business_id": "biz_pricing",
        "currency": Currency.EGP,
        "min_gross_margin_ratio": 0.2,
        "inventory_limits_by_sku": {"S1": 300},
        "candidate_offers": [
            PricingCandidateOffer(
                offer_id="only",
                sku_id="S1",
                selling_price=100.0,
                unit_cost=40.0,
                expected_monthly_demand=1000.0,
                is_current_offer=True,
            )
        ],
    }
    payload.update(overrides)
    return PricingProductMixRequest(**payload)  # type: ignore[arg-type]


def _inventory_request(**overrides: object) -> InventoryCashflowRequest:
    payload: dict[str, object] = {
        "business_id": "biz_inventory",
        "currency": Currency.EGP,
        "working_capital_limit": 2000.0,
        "skus": [
            InventorySKUSpec(
                sku_id="A",
                unit_purchase_cost=10.0,
                unit_contribution_margin=30.0,
                supplier_moq=50,
                max_order_qty=400,
                current_stock=0,
                expected_demand=300.0,
                baseline_order_qty=50,
            )
        ],
    }
    payload.update(overrides)
    return InventoryCashflowRequest(**payload)  # type: ignore[arg-type]


def _sales_request(**overrides: object) -> SalesCapacityRequest:
    payload: dict[str, object] = {
        "business_id": "biz_sales",
        "currency": Currency.EGP,
        "total_weekly_hours": 100.0,
        "tasks": [
            SalesTaskSegment(
                task_id="calls",
                current_weekly_hours=30.0,
                min_weekly_hours=0.0,
                max_weekly_hours=60.0,
                expected_realized_margin_per_hour=200.0,
            )
        ],
    }
    payload.update(overrides)
    return SalesCapacityRequest(**payload)  # type: ignore[arg-type]


_BUILDERS: dict[str, Callable[..., object]] = {
    "budget": _budget_request,
    "pricing": _pricing_request,
    "inventory": _inventory_request,
    "sales": _sales_request,
}

_JSON_PAYLOADS: dict[OptimizationModelName, dict[str, object]] = {
    OptimizationModelName.BUDGET_ALLOCATION: {
        "business_id": "biz_json_budget",
        "currency": "USD",
        "total_budget_max": "3000.5",
        "channels": [
            {
                "channel_id": "search",
                "current_spend": "500",
                "min_spend": 0,
                "max_spend": "2000",
                "net_margin_per_order": "20",
                "response_segments": [
                    {"max_spend": "1000", "marginal_orders_per_currency": "0.08"},
                    {"max_spend": 1000, "marginal_orders_per_currency": 0.04},
                ],
            }
        ],
    },
    OptimizationModelName.PRICING_PRODUCT_MIX: {
        "business_id": "biz_json_pricing",
        "currency": "EGP",
        "min_gross_margin_ratio": "0.2",
        "inventory_limits_by_sku": {"S1": "300"},
        "candidate_offers": [
            {
                "offer_id": "only",
                "sku_id": "S1",
                "selling_price": "100",
                "unit_cost": "40",
                "expected_monthly_demand": "1000",
                "is_current_offer": "true",
            }
        ],
    },
    OptimizationModelName.INVENTORY_CASHFLOW: {
        "business_id": "biz_json_inventory",
        "currency": "EGP",
        "working_capital_limit": "2000",
        "skus": [
            {
                "sku_id": "A",
                "unit_purchase_cost": "10",
                "unit_contribution_margin": "30",
                "supplier_moq": "50",
                "max_order_qty": "400",
                "current_stock": "0",
                "expected_demand": "300",
                "baseline_order_qty": "50",
            }
        ],
    },
    OptimizationModelName.SALES_CAPACITY: {
        "business_id": "biz_json_sales",
        "currency": "EGP",
        "total_weekly_hours": "100.5",
        "tasks": [
            {
                "task_id": "calls",
                "current_weekly_hours": "30",
                "min_weekly_hours": 0,
                "max_weekly_hours": "60",
                "expected_realized_margin_per_hour": "200",
            }
        ],
    },
}


_REQUEST_TYPES: dict[OptimizationModelName, type] = {
    OptimizationModelName.BUDGET_ALLOCATION: BudgetAllocationRequest,
    OptimizationModelName.PRICING_PRODUCT_MIX: PricingProductMixRequest,
    OptimizationModelName.INVENTORY_CASHFLOW: InventoryCashflowRequest,
    OptimizationModelName.SALES_CAPACITY: SalesCapacityRequest,
}


@pytest.mark.parametrize("model_name", list(_JSON_PAYLOADS))
def test_adapter_is_the_single_place_that_coerces_json(model_name: OptimizationModelName) -> None:
    request = parse_optimization_request(model_name, _JSON_PAYLOADS[model_name])

    assert isinstance(request, _REQUEST_TYPES[model_name])
    assert request.currency == Currency(_JSON_PAYLOADS[model_name]["currency"])
    assert isinstance(request.time_limit_ms, int)
    assert not isinstance(request.time_limit_ms, bool)


@pytest.mark.parametrize("model_name", list(_JSON_PAYLOADS))
def test_strict_models_reject_the_raw_json_payload(model_name: OptimizationModelName) -> None:
    with pytest.raises(ValidationError):
        _REQUEST_TYPES[model_name].model_validate(_JSON_PAYLOADS[model_name])


@pytest.mark.parametrize("model_name", list(_JSON_PAYLOADS))
def test_adapter_rejects_unknown_fields(model_name: OptimizationModelName) -> None:
    payload = dict(_JSON_PAYLOADS[model_name])
    payload["unexpected_field"] = 1

    with pytest.raises(ValidationError, match="extra_forbidden"):
        parse_optimization_request(model_name, payload)


@pytest.mark.parametrize("model_name", list(_JSON_PAYLOADS))
def test_adapter_rejects_a_non_numeric_string(model_name: OptimizationModelName) -> None:
    payload = dict(_JSON_PAYLOADS[model_name])
    payload["time_limit_ms"] = "fast"

    with pytest.raises(ValidationError):
        parse_optimization_request(model_name, payload)


@pytest.mark.parametrize("name", list(_BUILDERS))
def test_strict_models_reject_a_bool_where_a_number_belongs(name: str) -> None:
    builder = _BUILDERS[name]
    with pytest.raises(ValidationError):
        builder(**{"time_limit_ms": True})


@pytest.mark.parametrize("name", list(_BUILDERS))
def test_strict_models_reject_a_numeric_string(name: str) -> None:
    builder = _BUILDERS[name]
    with pytest.raises(ValidationError):
        builder(**{"time_limit_ms": "1500"})


@pytest.mark.parametrize("name", list(_BUILDERS))
def test_strict_models_reject_unknown_fields(name: str) -> None:
    builder = _BUILDERS[name]
    with pytest.raises(ValidationError, match="extra_forbidden"):
        builder(**{"unknown_key": 1.0})


@pytest.mark.parametrize(
    ("solver", "wrong_payload"),
    [
        (BudgetAllocationSolver(), _sales_request()),
        (PricingProductMixSolver(), _budget_request()),
        (InventoryCashflowSolver(), _pricing_request()),
        (SalesCapacitySolver(), _inventory_request()),
    ],
)
def test_solver_rejects_the_wrong_request_type(solver: object, wrong_payload: object) -> None:
    with pytest.raises(ValidationError):
        solver.solve(wrong_payload)  # type: ignore[attr-defined]


def test_pricing_rejects_a_unit_cost_at_or_above_the_selling_price() -> None:
    for cost in (100.0, 120.0):
        with pytest.raises(ValidationError, match="unit_cost"):
            PricingCandidateOffer(
                offer_id="loss_maker",
                sku_id="S1",
                selling_price=100.0,
                unit_cost=cost,
                expected_monthly_demand=50.0,
            )


def test_pricing_rejects_duplicate_offer_ids() -> None:
    offer = _pricing_request().candidate_offers[0]
    with pytest.raises(ValidationError, match="unique"):
        _pricing_request(candidate_offers=[offer, offer])


def test_pricing_rejects_an_inventory_limit_for_an_unknown_sku() -> None:
    with pytest.raises(ValidationError, match="no candidate offer"):
        _pricing_request(inventory_limits_by_sku={"S1": 300, "S9": 100})


def test_budget_rejects_duplicate_channels() -> None:
    channel = _budget_request().channels[0]
    with pytest.raises(ValidationError, match="unique"):
        _budget_request(channels=[channel, channel])


def test_inventory_rejects_duplicate_skus() -> None:
    sku = _inventory_request().skus[0]
    with pytest.raises(ValidationError, match="unique"):
        _inventory_request(skus=[sku, sku])


def test_sales_rejects_duplicate_tasks() -> None:
    task = _sales_request().tasks[0]
    with pytest.raises(ValidationError, match="unique"):
        _sales_request(tasks=[task, task])


def test_adapter_output_solves_on_the_selected_model() -> None:
    request = parse_optimization_request(
        OptimizationModelName.SALES_CAPACITY, _JSON_PAYLOADS[OptimizationModelName.SALES_CAPACITY]
    )
    result = SalesCapacitySolver().solve(request)

    assert result.optimal_objective == pytest.approx(60.0 * 200.0, abs=0.01)
    assert result.decision_variables["plan_verified"] == 1.0
