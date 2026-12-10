from __future__ import annotations

import pytest

from core.contracts import (
    Currency,
    InventoryCashflowRequest,
    InventorySKUSpec,
    OptimizationModelName,
    OptimizationStatus,
)
from core.optimization import InventoryCashflowSolver, OptimizationRegistry


def _sku(**overrides: object) -> InventorySKUSpec:
    payload: dict[str, object] = {
        "sku_id": "SKU_A",
        "unit_purchase_cost": 10.0,
        "unit_contribution_margin": 30.0,
        "supplier_moq": 0,
        "max_order_qty": 500,
        "current_stock": 0,
        "expected_demand": 500.0,
        "stockout_penalty_per_unit": 5.0,
        "holding_cost_per_unit": 2.0,
        "storage_units_per_item": 1.0,
        "baseline_order_qty": 100,
    }
    payload.update(overrides)
    return InventorySKUSpec(**payload)  # type: ignore[arg-type]


def test_moq_linking_and_cash_ceiling_hold() -> None:
    solver = InventoryCashflowSolver()
    req = InventoryCashflowRequest(
        business_id="biz_inv",
        currency=Currency.EGP,
        working_capital_limit=2000.0,
        skus=[
            _sku(sku_id="A", unit_purchase_cost=10.0, supplier_moq=100, max_order_qty=500),
            _sku(
                sku_id="B",
                unit_purchase_cost=20.0,
                unit_contribution_margin=40.0,
                supplier_moq=50,
                max_order_qty=400,
            ),
        ],
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.OPTIMAL
    assert res.model_name == OptimizationModelName.INVENTORY_CASHFLOW
    assert res.solve_time_ms < 2000.0

    spec_by_id = {s.sku_id: s for s in req.skus}
    cash = 0.0
    for sku_id, spec in spec_by_id.items():
        qty = res.decision_variables[f"order_qty:{sku_id}"]
        assert float(qty).is_integer(), "reorder quantities must be integral"
        assert 0 <= qty <= spec.max_order_qty
        if qty > 0 and spec.supplier_moq > 0:
            assert qty >= spec.supplier_moq
        cash += spec.unit_purchase_cost * qty
    assert cash <= req.working_capital_limit + 1e-6
    assert res.decision_variables["cash_used_total"] == pytest.approx(cash, abs=0.01)


def test_expected_sales_are_min_of_supply_and_demand() -> None:
    solver = InventoryCashflowSolver()
    req = InventoryCashflowRequest(
        business_id="biz_sales",
        currency=Currency.EGP,
        working_capital_limit=100000.0,
        skus=[
            _sku(sku_id="short", current_stock=10, expected_demand=400.0, max_order_qty=100),
            _sku(
                sku_id="plenty",
                current_stock=900,
                expected_demand=120.0,
                max_order_qty=100,
                unit_purchase_cost=5.0,
            ),
        ],
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.OPTIMAL
    assert res.decision_variables["order_qty:short"] == 100
    assert res.decision_variables["units_sold:short"] == pytest.approx(110.0)
    assert res.decision_variables["stockout_units:short"] == pytest.approx(290.0)
    assert res.decision_variables["order_qty:plenty"] == 0
    assert res.decision_variables["leftover_units:plenty"] == pytest.approx(780.0)


def test_working_capital_shadow_price_matches_finite_difference() -> None:
    solver = InventoryCashflowSolver()
    req = InventoryCashflowRequest(
        business_id="biz_cash",
        currency=Currency.EGP,
        working_capital_limit=2000.0,
        skus=[
            _sku(sku_id="A"),
            _sku(sku_id="B", unit_purchase_cost=20.0, unit_contribution_margin=40.0),
        ],
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.OPTIMAL
    assert "working_capital_limit" in res.binding_constraints
    dual = {
        sp.constraint_name: sp for sp in res.shadow_prices
    }["working_capital_limit"].dual_value
    assert dual > 0.0

    delta = 50.0
    relaxed = solver.solve(
        req.model_copy(update={"working_capital_limit": req.working_capital_limit + delta})
    )
    empirical_per_unit = (relaxed.optimal_objective - res.optimal_objective) / delta
    assert empirical_per_unit == pytest.approx(dual, abs=0.05)


def test_storage_capacity_is_enforced_and_priced() -> None:
    solver = InventoryCashflowSolver()
    req = InventoryCashflowRequest(
        business_id="biz_storage",
        currency=Currency.EGP,
        working_capital_limit=100000.0,
        storage_capacity_units=300.0,
        skus=[
            _sku(sku_id="A", max_order_qty=400, storage_units_per_item=1.0),
            _sku(
                sku_id="B",
                unit_purchase_cost=12.0,
                unit_contribution_margin=45.0,
                max_order_qty=400,
                storage_units_per_item=2.0,
            ),
        ],
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.OPTIMAL
    used = sum(
        spec.storage_units_per_item
        * (spec.current_stock + res.decision_variables[f"order_qty:{spec.sku_id}"])
        for spec in req.skus
    )
    assert used <= req.storage_capacity_units + 1e-6
    assert "storage_capacity_units" in res.binding_constraints

    dual = {
        sp.constraint_name: sp for sp in res.shadow_prices
    }["storage_capacity_units"].dual_value
    delta = 10.0
    relaxed = solver.solve(
        req.model_copy(update={"storage_capacity_units": req.storage_capacity_units + delta})
    )
    empirical = (relaxed.optimal_objective - res.optimal_objective) / delta
    assert empirical == pytest.approx(dual, abs=0.05)


def test_moq_above_order_ceiling_returns_relaxation_report() -> None:
    solver = InventoryCashflowSolver()
    req = InventoryCashflowRequest(
        business_id="biz_moq",
        currency=Currency.EGP,
        working_capital_limit=100000.0,
        skus=[_sku(sku_id="A", supplier_moq=600, max_order_qty=500)],
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.INFEASIBLE_RELAXED
    assert res.relaxation_report is not None
    rel = res.relaxation_report.relaxations[0]
    assert rel.constraint_name == "supplier_moq:A"
    assert rel.required_relaxation == pytest.approx(100.0)
    assert rel.suggested_new_limit == pytest.approx(500.0)
    assert rel.explanation.en and rel.explanation.ar
    assert res.decision_variables["order_qty:A"] <= 500


def test_existing_stock_overflows_storage_returns_relaxation_report() -> None:
    solver = InventoryCashflowSolver()
    req = InventoryCashflowRequest(
        business_id="biz_overflow",
        currency=Currency.EGP,
        working_capital_limit=100000.0,
        storage_capacity_units=10.0,
        skus=[_sku(sku_id="A", current_stock=80, storage_units_per_item=2.0)],
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.INFEASIBLE_RELAXED
    assert res.relaxation_report is not None
    rel = res.relaxation_report.relaxations[0]
    assert rel.constraint_name == "storage_capacity_units"
    assert rel.required_relaxation == pytest.approx(150.0)


def test_unused_cash_leaves_zero_shadow_price_and_registry_dispatches() -> None:
    reg = OptimizationRegistry()
    req = InventoryCashflowRequest(
        business_id="biz_slack",
        currency=Currency.EGP,
        working_capital_limit=1_000_000.0,
        skus=[_sku(sku_id="A", max_order_qty=100)],
    )
    res = reg.solve(OptimizationModelName.INVENTORY_CASHFLOW, req)

    assert res.status == OptimizationStatus.OPTIMAL
    duals = {sp.constraint_name: sp for sp in res.shadow_prices}
    assert duals["working_capital_limit"].dual_value == pytest.approx(0.0, abs=1e-6)
    assert duals["working_capital_limit"].is_binding is False
    assert res.optimal_objective >= res.baseline_objective


def test_moq_conflict_repairs_to_the_ceiling_and_orders_at_it() -> None:
    solver = InventoryCashflowSolver()
    req = InventoryCashflowRequest(
        business_id="biz_moq_repair",
        currency=Currency.EGP,
        working_capital_limit=100000.0,
        skus=[_sku(sku_id="A", supplier_moq=600, max_order_qty=500, expected_demand=500.0)],
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.INFEASIBLE_RELAXED
    assert res.decision_variables["plan_verified"] == 1.0
    assert res.decision_variables["order_qty:A"] == 500
    assert res.decision_variables["units_sold:A"] == pytest.approx(500.0)
    assert res.relaxation_report.relaxations[0].suggested_new_limit == pytest.approx(500.0)


def test_overflowing_stock_repair_orders_nothing_and_is_verified() -> None:
    solver = InventoryCashflowSolver()
    req = InventoryCashflowRequest(
        business_id="biz_overflow_repair",
        currency=Currency.EGP,
        working_capital_limit=100000.0,
        storage_capacity_units=10.0,
        skus=[_sku(sku_id="A", current_stock=80, storage_units_per_item=2.0)],
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.INFEASIBLE_RELAXED
    assert res.decision_variables["plan_verified"] == 1.0
    assert res.decision_variables["order_qty:A"] == 0
    assert res.decision_variables["storage_capacity_effective"] == pytest.approx(160.0)
    assert res.decision_variables["storage_used_total"] == pytest.approx(160.0)


def test_expected_profit_is_recomputed_from_sku_economics() -> None:
    solver = InventoryCashflowSolver()
    req = InventoryCashflowRequest(
        business_id="biz_recompute",
        currency=Currency.EGP,
        working_capital_limit=2000.0,
        storage_capacity_units=900.0,
        skus=[
            _sku(sku_id="A", current_stock=20, expected_demand=300.0, max_order_qty=400),
            _sku(
                sku_id="B",
                unit_purchase_cost=20.0,
                unit_contribution_margin=40.0,
                expected_demand=200.0,
            ),
        ],
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.OPTIMAL
    profit = 0.0
    for sku in req.skus:
        qty = int(res.decision_variables[f"order_qty:{sku.sku_id}"])
        supply = sku.current_stock + qty
        sold = min(sku.expected_demand, float(supply))
        profit += (
            sku.unit_contribution_margin * sold
            - sku.stockout_penalty_per_unit * max(0.0, sku.expected_demand - sold)
            - sku.holding_cost_per_unit * max(0.0, float(supply) - sold)
        )
    assert res.optimal_objective == pytest.approx(profit, abs=0.01)
    assert res.decision_variables["objective_recomputed"] == pytest.approx(profit, abs=0.01)
    assert res.decision_variables["plan_verified"] == 1.0


def test_rounded_quantities_that_break_a_row_fall_back_to_a_feasible_plan(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import numpy as np

    from core.optimization.models import inventory_cashflow
    from core.optimization.models._shared import MilpSolution, SolveStatus

    request = InventoryCashflowRequest(
        business_id="biz_rounding",
        currency=Currency.EGP,
        working_capital_limit=1000.0,
        skus=[_sku(sku_id="A", unit_purchase_cost=10.0, max_order_qty=500, expected_demand=500.0)],
    )
    fractional = np.array([100.6, 1.0, 100.6])
    monkeypatch.setattr(
        inventory_cashflow,
        "solve_milp",
        lambda *_, **__: MilpSolution(
            SolveStatus.OPTIMAL, fractional, -3000.0, "Optimal", 0.0, 0, None
        ),
    )
    res = InventoryCashflowSolver().solve(request)

    assert res.decision_variables["order_qty:A"] == 100
    assert res.decision_variables["plan_verified"] == 1.0
    assert res.decision_variables["cash_used_total"] == pytest.approx(1000.0)


def test_optimal_uplift_is_asserted_when_the_baseline_is_affordable() -> None:
    request = InventoryCashflowRequest(
        business_id="biz_inventory_uplift",
        currency=Currency.EGP,
        working_capital_limit=2000.0,
        skus=[_sku()],
    )
    res = InventoryCashflowSolver().solve(request)

    assert res.status == OptimizationStatus.OPTIMAL
    assert res.decision_variables["baseline_feasible"] == 1.0
    assert res.decision_variables["optimal_uplift_verified"] == 1.0
    assert res.decision_variables["uplift_negative_allowed"] == 0.0
    assert res.optimal_objective >= res.baseline_objective


def test_negative_uplift_is_explicit_when_the_baseline_cannot_be_afforded() -> None:
    request = InventoryCashflowRequest(
        business_id="biz_inventory_negative_uplift",
        currency=Currency.EGP,
        working_capital_limit=500.0,
        skus=[_sku(baseline_order_qty=100)],
    )
    res = InventoryCashflowSolver().solve(request)

    assert res.status == OptimizationStatus.OPTIMAL
    assert res.decision_variables["baseline_cash_feasible"] == 0.0
    assert res.decision_variables["baseline_feasible"] == 0.0
    assert res.decision_variables["uplift_negative_allowed"] == 1.0
    assert res.decision_variables["optimal_uplift_verified"] == 0.0
    assert res.objective_uplift < 0.0


def test_free_holding_cost_does_not_tie_up_cash_beyond_demand() -> None:
    solver = InventoryCashflowSolver()
    req = InventoryCashflowRequest(
        business_id="biz_inv",
        currency=Currency.EGP,
        working_capital_limit=10000.0,
        skus=[
            _sku(
                sku_id="A",
                supplier_moq=50,
                max_order_qty=400,
                expected_demand=300.0,
                stockout_penalty_per_unit=0.0,
                holding_cost_per_unit=0.0,
                baseline_order_qty=50,
            ),
            _sku(
                sku_id="B",
                supplier_moq=80,
                max_order_qty=400,
                current_stock=250,
                expected_demand=300.0,
                stockout_penalty_per_unit=0.0,
                holding_cost_per_unit=0.0,
                baseline_order_qty=0,
            ),
        ],
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.OPTIMAL
    assert res.decision_variables["order_qty:A"] == 300.0
    assert res.decision_variables["order_qty:B"] == 80.0
    assert res.decision_variables["cash_used_total"] == pytest.approx(3800.0)
    assert res.optimal_objective == pytest.approx(600 * 30.0)
    assert res.decision_variables["plan_verified"] == 1.0
