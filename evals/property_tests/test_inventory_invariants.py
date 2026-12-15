from __future__ import annotations

import random
from typing import Any

import pytest

from core.contracts import (
    Currency,
    InventoryCashflowRequest,
    InventorySKUSpec,
    OptimizationStatus,
)
from core.optimization import InventoryCashflowSolver

_INSTANCES = 150


def _expected_profit(sku: InventorySKUSpec, order_qty: int) -> float:
    supply = sku.current_stock + order_qty
    sold = min(sku.expected_demand, float(supply))
    stockout = max(0.0, sku.expected_demand - sold)
    leftover = max(0.0, float(supply) - sold)
    return (
        sku.unit_contribution_margin * sold
        - sku.stockout_penalty_per_unit * stockout
        - sku.holding_cost_per_unit * leftover
    )


def _generate_random_instance(rng: random.Random, idx: int) -> InventoryCashflowRequest:
    n_skus = rng.randint(1, 4)
    skus: list[InventorySKUSpec] = []
    for i in range(n_skus):
        cost = round(rng.uniform(5.0, 400.0), 2)
        max_order = rng.randint(20, 600)
        moq = 0 if rng.random() < 0.4 else rng.randint(1, min(60, max_order))
        skus.append(
            InventorySKUSpec(
                sku_id=f"S{i}",
                unit_purchase_cost=cost,
                unit_contribution_margin=round(cost * rng.uniform(0.2, 2.0), 2),
                supplier_moq=moq,
                max_order_qty=max_order,
                current_stock=rng.randint(0, 100),
                expected_demand=round(rng.uniform(0.0, 500.0), 1),
                stockout_penalty_per_unit=round(rng.uniform(0.0, 20.0), 2),
                holding_cost_per_unit=round(rng.uniform(0.0, 10.0), 2),
                storage_units_per_item=round(rng.uniform(0.5, 3.0), 2),
                baseline_order_qty=rng.randint(0, max_order),
            )
        )

    full_cost = sum(sku.unit_purchase_cost * sku.max_order_qty for sku in skus)
    working_capital = max(1.0, round(full_cost * rng.uniform(0.15, 1.2), 2))

    storage: float | None = None
    if rng.random() < 0.5:
        on_hand = sum(sku.storage_units_per_item * sku.current_stock for sku in skus)
        storage = round(on_hand + rng.uniform(0.0, 800.0), 2)

    return InventoryCashflowRequest(
        business_id=f"prop_inventory_{idx}",
        currency=Currency.EGP,
        working_capital_limit=working_capital,
        storage_capacity_units=storage,
        skus=skus,
    )


def _assert_plan_feasible(request: InventoryCashflowRequest, res: Any) -> None:
    dv = res.decision_variables
    cash = 0.0
    storage = 0.0
    profit = 0.0
    for sku in request.skus:
        qty = dv[f"order_qty:{sku.sku_id}"]
        assert float(qty).is_integer()
        assert 0 <= qty <= sku.max_order_qty
        if qty > 0 and sku.supplier_moq > 0:
            assert qty >= sku.supplier_moq
        cash += sku.unit_purchase_cost * qty
        storage += sku.storage_units_per_item * (sku.current_stock + qty)

        sold = min(sku.expected_demand, float(sku.current_stock + qty))
        assert dv[f"units_sold:{sku.sku_id}"] == pytest.approx(sold, abs=1e-6)
        profit += _expected_profit(sku, int(qty))

    assert cash <= request.working_capital_limit + 1e-6
    if request.storage_capacity_units is not None:
        assert storage <= request.storage_capacity_units + 1e-6
    assert res.optimal_objective == pytest.approx(profit, abs=0.5)


def test_inventory_150_seeded_property_invariants() -> None:
    rng = random.Random(20261210)
    solver = InventoryCashflowSolver()
    optimal_count = 0

    for idx in range(_INSTANCES):
        request = _generate_random_instance(rng, idx)
        res = solver.solve(request)

        assert res.status == OptimizationStatus.OPTIMAL
        assert res.solve_time_ms < 2000.0
        optimal_count += 1
        _assert_plan_feasible(request, res)

        if res.decision_variables["baseline_feasible"] == 1.0:
            assert res.optimal_objective >= res.baseline_objective - 0.5

        richer = solver.solve(
            request.model_copy(
                update={"working_capital_limit": request.working_capital_limit * 1.1 + 1.0}
            )
        )
        assert richer.status == OptimizationStatus.OPTIMAL
        assert richer.optimal_objective >= res.optimal_objective - 0.5

    assert optimal_count == _INSTANCES


def test_inventory_monotonic_in_working_capital_hypothesis() -> None:
    hypothesis = pytest.importorskip("hypothesis")
    given = hypothesis.given
    st = hypothesis.strategies

    solver = InventoryCashflowSolver()
    base_skus = [
        InventorySKUSpec(
            sku_id="A",
            unit_purchase_cost=10.0,
            unit_contribution_margin=30.0,
            supplier_moq=20,
            max_order_qty=500,
            current_stock=10,
            expected_demand=400.0,
            stockout_penalty_per_unit=4.0,
            holding_cost_per_unit=2.0,
        ),
        InventorySKUSpec(
            sku_id="B",
            unit_purchase_cost=25.0,
            unit_contribution_margin=60.0,
            supplier_moq=10,
            max_order_qty=200,
            current_stock=0,
            expected_demand=300.0,
            stockout_penalty_per_unit=9.0,
            holding_cost_per_unit=3.0,
        ),
    ]

    @hypothesis.settings(max_examples=20, deadline=None, derandomize=True)
    @given(
        cash=st.floats(min_value=200.0, max_value=20000.0),
        extra=st.floats(min_value=0.0, max_value=5000.0),
    )
    def _property(cash: float, extra: float) -> None:
        request = InventoryCashflowRequest(
            business_id="hyp_inventory",
            currency=Currency.EGP,
            working_capital_limit=cash,
            skus=base_skus,
        )
        base = solver.solve(request)
        richer = solver.solve(
            request.model_copy(update={"working_capital_limit": cash + extra})
        )
        assert base.status == OptimizationStatus.OPTIMAL
        assert richer.status == OptimizationStatus.OPTIMAL
        assert richer.optimal_objective >= base.optimal_objective - 1e-6

    _property()


def test_inventory_verified_plan_and_recomputed_objective_invariants() -> None:
    rng = random.Random(20261212)
    solver = InventoryCashflowSolver()
    checked = 0

    for idx in range(80):
        request = _generate_random_instance(rng, idx)
        res = solver.solve(request)

        assert res.decision_variables["plan_verified"] == 1.0
        assert res.decision_variables["plan_max_violation"] <= 1e-4
        if res.status != OptimizationStatus.OPTIMAL:
            continue

        profit = 0.0
        cash = 0.0
        storage = 0.0
        for sku in request.skus:
            qty = int(res.decision_variables[f"order_qty:{sku.sku_id}"])
            assert float(qty).is_integer()
            assert 0 <= qty <= sku.max_order_qty
            profit += _expected_profit(sku, qty)
            cash += sku.unit_purchase_cost * qty
            storage += sku.storage_units_per_item * (sku.current_stock + qty)
        assert res.optimal_objective == pytest.approx(profit, abs=0.5)
        assert res.decision_variables["objective_recomputed"] == pytest.approx(profit, abs=0.5)
        assert cash <= request.working_capital_limit + 1e-6
        if request.storage_capacity_units is not None:
            assert storage <= request.storage_capacity_units + 1e-6
        checked += 1

    assert checked == 80
