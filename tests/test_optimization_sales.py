from __future__ import annotations

import pytest

from core.contracts import (
    Currency,
    OptimizationModelName,
    OptimizationStatus,
    SalesCapacityRequest,
    SalesTaskSegment,
)
from core.optimization import OptimizationRegistry, SalesCapacitySolver


def _tasks() -> list[SalesTaskSegment]:
    return [
        SalesTaskSegment(
            task_id="cod_confirmation",
            current_weekly_hours=45.0,
            min_weekly_hours=20.0,
            max_weekly_hours=60.0,
            expected_realized_margin_per_hour=180.0,
        ),
        SalesTaskSegment(
            task_id="abandoned_cart",
            current_weekly_hours=30.0,
            min_weekly_hours=0.0,
            max_weekly_hours=50.0,
            expected_realized_margin_per_hour=260.0,
        ),
        SalesTaskSegment(
            task_id="reactivation",
            current_weekly_hours=25.0,
            min_weekly_hours=10.0,
            max_weekly_hours=40.0,
            expected_realized_margin_per_hour=120.0,
        ),
    ]


def test_hours_follow_margin_per_hour_and_respect_every_bound() -> None:
    solver = SalesCapacitySolver()
    req = SalesCapacityRequest(
        business_id="biz_sales", currency=Currency.EGP, total_weekly_hours=120.0, tasks=_tasks()
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.OPTIMAL
    assert res.model_name == OptimizationModelName.SALES_CAPACITY
    assert res.solve_time_ms < 2000.0
    assert res.optimal_objective > res.baseline_objective

    hours = {t.task_id: res.decision_variables[f"hours:{t.task_id}"] for t in req.tasks}
    assert sum(hours.values()) <= req.total_weekly_hours + 1e-6
    for task in req.tasks:
        assert hours[task.task_id] >= task.min_weekly_hours - 1e-6
        assert hours[task.task_id] <= task.max_weekly_hours + 1e-6

    assert hours["abandoned_cart"] == pytest.approx(50.0)
    assert hours["cod_confirmation"] == pytest.approx(60.0)
    assert hours["reactivation"] == pytest.approx(10.0)

    expected = sum(
        task.expected_realized_margin_per_hour * hours[task.task_id] for task in req.tasks
    )
    assert res.optimal_objective == pytest.approx(expected, abs=0.5)


def test_total_hours_dual_is_exact_value_of_one_more_team_hour() -> None:
    solver = SalesCapacitySolver()
    req = SalesCapacityRequest(
        business_id="biz_dual", currency=Currency.EGP, total_weekly_hours=120.0, tasks=_tasks()
    )
    res = solver.solve(req)

    assert "total_weekly_hours" in res.binding_constraints
    row = {sp.constraint_name: sp for sp in res.shadow_prices}["total_weekly_hours"]
    assert row.slack == pytest.approx(0.0, abs=1e-6)
    assert row.unit_description.en.startswith("Measured exact LP dual")
    assert row.dual_value > 0.0

    plus_one = solver.solve(req.model_copy(update={"total_weekly_hours": 121.0}))
    minus_one = solver.solve(req.model_copy(update={"total_weekly_hours": 119.0}))
    right = plus_one.optimal_objective - res.optimal_objective
    left = res.optimal_objective - minus_one.optimal_objective
    assert right == pytest.approx(120.0, abs=1e-6)
    assert left == pytest.approx(180.0, abs=1e-6)
    assert right - 1e-6 <= row.dual_value <= left + 1e-6


def test_slack_capacity_reports_unused_hours_and_cap_duals() -> None:
    solver = SalesCapacitySolver()
    req = SalesCapacityRequest(
        business_id="biz_slack", currency=Currency.EGP, total_weekly_hours=500.0, tasks=_tasks()
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.OPTIMAL
    assert res.decision_variables["unused_hours"] == pytest.approx(500.0 - 150.0, abs=1e-6)
    assert "total_weekly_hours" not in res.binding_constraints

    duals = {sp.constraint_name: sp for sp in res.shadow_prices}
    assert duals["task_max:abandoned_cart"].dual_value == pytest.approx(260.0, abs=1e-6)
    assert duals["task_max:cod_confirmation"].dual_value == pytest.approx(180.0, abs=1e-6)
    assert duals["total_weekly_hours"].dual_value == pytest.approx(0.0, abs=1e-6)


def test_minimum_hours_are_honoured_even_when_unprofitable() -> None:
    solver = SalesCapacitySolver()
    req = SalesCapacityRequest(
        business_id="biz_min",
        currency=Currency.EGP,
        total_weekly_hours=40.0,
        tasks=[
            SalesTaskSegment(
                task_id="support",
                current_weekly_hours=10.0,
                min_weekly_hours=15.0,
                max_weekly_hours=40.0,
                expected_realized_margin_per_hour=0.0,
            ),
            SalesTaskSegment(
                task_id="sales",
                current_weekly_hours=10.0,
                min_weekly_hours=0.0,
                max_weekly_hours=40.0,
                expected_realized_margin_per_hour=500.0,
            ),
        ],
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.OPTIMAL
    assert res.decision_variables["hours:support"] == pytest.approx(15.0)
    assert res.decision_variables["hours:sales"] == pytest.approx(25.0)


def test_minimums_above_capacity_return_relaxed_plan_not_bare_error() -> None:
    solver = SalesCapacitySolver()
    req = SalesCapacityRequest(
        business_id="biz_infeasible",
        currency=Currency.EGP,
        total_weekly_hours=20.0,
        tasks=_tasks(),
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.INFEASIBLE_RELAXED
    assert res.relaxation_report is not None
    assert res.relaxation_report.reason.ar
    rel = res.relaxation_report.relaxations[0]
    assert rel.constraint_name == "total_weekly_hours"
    assert rel.required_relaxation == pytest.approx(10.0, abs=1e-6)
    assert rel.suggested_new_limit == pytest.approx(30.0, abs=1e-6)
    assert res.decision_variables["baseline_feasible"] == 0.0

    assert res.decision_variables["hours_total"] == pytest.approx(30.0, abs=1e-6)
    for task in req.tasks:
        assert res.decision_variables[f"hours:{task.task_id}"] >= task.min_weekly_hours - 1e-6


def test_registry_dispatches_sales_capacity_model() -> None:
    reg = OptimizationRegistry()
    req = SalesCapacityRequest(
        business_id="biz_reg", currency=Currency.EGP, total_weekly_hours=100.0, tasks=_tasks()
    )
    res = reg.solve(OptimizationModelName.SALES_CAPACITY, req)
    assert res.status == OptimizationStatus.OPTIMAL
    duals = {sp.constraint_name: sp.dual_value for sp in res.shadow_prices}
    assert set(res.binding_constraints) == {
        "total_weekly_hours",
        "task_max:abandoned_cart",
        "task_min:reactivation",
    }
    assert duals["total_weekly_hours"] == pytest.approx(180.0, abs=1e-6)
    assert duals["task_max:abandoned_cart"] == pytest.approx(80.0, abs=1e-6)
    assert duals["task_min:reactivation"] == pytest.approx(60.0, abs=1e-6)


def test_relaxed_plan_respects_the_relaxed_capacity_not_the_original() -> None:
    solver = SalesCapacitySolver()
    req = SalesCapacityRequest(
        business_id="biz_relaxed_check",
        currency=Currency.EGP,
        total_weekly_hours=20.0,
        tasks=_tasks(),
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.INFEASIBLE_RELAXED
    assert res.decision_variables["plan_verified"] == 1.0
    assert res.decision_variables["hours_capacity"] == pytest.approx(30.0)
    assert res.decision_variables["hours_total"] == pytest.approx(30.0)
    assert res.decision_variables["hours_total"] > req.total_weekly_hours
    assert res.decision_variables["relaxed_row_count"] == 1.0

    repaired = solver.solve(req.model_copy(update={"total_weekly_hours": 30.0}))
    assert repaired.status == OptimizationStatus.OPTIMAL
    assert repaired.optimal_objective == pytest.approx(res.optimal_objective, abs=0.5)


def test_objective_is_recomputed_and_dual_sign_follows_relaxation() -> None:
    solver = SalesCapacitySolver()
    req = SalesCapacityRequest(
        business_id="biz_sign", currency=Currency.EGP, total_weekly_hours=120.0, tasks=_tasks()
    )
    res = solver.solve(req)

    recomputed = sum(
        task.expected_realized_margin_per_hour * res.decision_variables[f"hours:{task.task_id}"]
        for task in req.tasks
    )
    assert res.decision_variables["objective_recomputed"] == pytest.approx(recomputed, abs=0.5)
    assert res.decision_variables["plan_verified"] == 1.0

    row = {sp.constraint_name: sp for sp in res.shadow_prices}["total_weekly_hours"]
    assert row.dual_value > 0.0
    wider = solver.solve(req.model_copy(update={"total_weekly_hours": 121.0}))
    narrower = solver.solve(req.model_copy(update={"total_weekly_hours": 119.0}))
    right = wider.optimal_objective - res.optimal_objective
    left = res.optimal_objective - narrower.optimal_objective
    assert narrower.optimal_objective < res.optimal_objective
    assert right - 1e-6 <= row.dual_value <= left + 1e-6


def test_relaxed_path_fits_a_tiny_time_budget() -> None:
    solver = SalesCapacitySolver()
    req = SalesCapacityRequest(
        business_id="biz_tiny_budget",
        currency=Currency.EGP,
        total_weekly_hours=20.0,
        tasks=_tasks(),
        time_limit_ms=10,
    )
    res = solver.solve(req)

    assert res.status in {
        OptimizationStatus.INFEASIBLE_RELAXED,
        OptimizationStatus.INFEASIBLE,
    }
    assert res.solve_time_ms < 2000.0
    assert res.decision_variables["solve_measured_ms"] <= 100.0
    if res.status == OptimizationStatus.INFEASIBLE_RELAXED:
        assert res.decision_variables["plan_verified"] == 1.0
        assert res.relaxation_report is not None


def test_optimal_uplift_is_asserted_when_the_baseline_is_executable() -> None:
    request = SalesCapacityRequest(
        business_id="biz_sales_uplift",
        currency=Currency.EGP,
        total_weekly_hours=120.0,
        tasks=_tasks(),
    )
    res = SalesCapacitySolver().solve(request)

    assert res.status == OptimizationStatus.OPTIMAL
    assert res.decision_variables["baseline_feasible"] == 1.0
    assert res.decision_variables["optimal_uplift_verified"] == 1.0
    assert res.decision_variables["uplift_negative_allowed"] == 0.0
    assert res.decision_variables["uplift_rounding_allowance"] >= 0.0
    assert res.optimal_objective >= res.baseline_objective


def test_negative_uplift_relaxed_case_is_explicit_not_inferred() -> None:
    request = SalesCapacityRequest(
        business_id="biz_sales_negative_uplift",
        currency=Currency.EGP,
        total_weekly_hours=20.0,
        tasks=_tasks(),
    )
    res = SalesCapacitySolver().solve(request)

    assert res.status == OptimizationStatus.INFEASIBLE_RELAXED
    assert res.decision_variables["baseline_feasible"] == 0.0
    assert res.decision_variables["uplift_negative_allowed"] == 1.0
    assert res.decision_variables["optimal_uplift_verified"] == 0.0
    assert res.objective_uplift < 0.0
    assert res.optimal_objective == res.baseline_objective + res.objective_uplift
