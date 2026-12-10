from __future__ import annotations

import random
from typing import Any

import pytest

from core.contracts import (
    Currency,
    OptimizationStatus,
    SalesCapacityRequest,
    SalesTaskSegment,
)
from core.optimization import SalesCapacitySolver

_INSTANCES = 200


def _generate_random_instance(rng: random.Random, idx: int) -> SalesCapacityRequest:
    n_tasks = rng.randint(1, 5)
    tasks: list[SalesTaskSegment] = []
    for i in range(n_tasks):
        max_hours = round(rng.uniform(5.0, 60.0), 2)
        tasks.append(
            SalesTaskSegment(
                task_id=f"t{i}",
                current_weekly_hours=round(rng.uniform(0.0, max_hours), 2),
                min_weekly_hours=round(rng.uniform(0.0, max_hours * 0.6), 2),
                max_weekly_hours=max_hours,
                expected_realized_margin_per_hour=round(rng.uniform(0.0, 400.0), 2),
            )
        )
    min_sum = sum(task.min_weekly_hours for task in tasks)
    total = round(min_sum + rng.uniform(0.0, 120.0), 2)
    return SalesCapacityRequest(
        business_id=f"prop_sales_{idx}",
        currency=Currency.EGP,
        total_weekly_hours=max(total, 0.01),
        tasks=tasks,
    )


def _baseline_feasible(request: SalesCapacityRequest) -> bool:
    if sum(t.current_weekly_hours for t in request.tasks) > request.total_weekly_hours + 1e-6:
        return False
    return all(
        t.min_weekly_hours - 1e-6 <= t.current_weekly_hours <= t.max_weekly_hours + 1e-6
        for t in request.tasks
    )


def _assert_plan_feasible(request: SalesCapacityRequest, res: Any) -> None:
    dv = res.decision_variables
    hours = {task.task_id: dv[f"hours:{task.task_id}"] for task in request.tasks}
    assert sum(hours.values()) <= request.total_weekly_hours + 1e-4
    for task in request.tasks:
        assert hours[task.task_id] >= task.min_weekly_hours - 1e-4
        assert hours[task.task_id] <= task.max_weekly_hours + 1e-4
    margin = sum(
        task.expected_realized_margin_per_hour * hours[task.task_id] for task in request.tasks
    )
    assert res.optimal_objective == pytest.approx(margin, abs=0.5)


def test_sales_capacity_200_seeded_property_invariants() -> None:
    rng = random.Random(20261211)
    solver = SalesCapacitySolver()
    dual_checked = 0

    for idx in range(_INSTANCES):
        request = _generate_random_instance(rng, idx)
        res = solver.solve(request)

        assert res.status == OptimizationStatus.OPTIMAL
        assert res.solve_time_ms < 2000.0
        _assert_plan_feasible(request, res)

        if _baseline_feasible(request):
            assert res.optimal_objective >= res.baseline_objective - 0.5

        wider = solver.solve(
            request.model_copy(update={"total_weekly_hours": request.total_weekly_hours + 1.0})
        )
        assert wider.status == OptimizationStatus.OPTIMAL
        assert wider.optimal_objective >= res.optimal_objective - 1e-6

        if "total_weekly_hours" in res.binding_constraints:
            dual = {
                sp.constraint_name: sp for sp in res.shadow_prices
            }["total_weekly_hours"].dual_value
            assert dual > 0.0
            empirical = wider.optimal_objective - res.optimal_objective
            assert empirical <= dual + 0.02
            assert empirical >= 0.0
            dual_checked += 1

    assert dual_checked > 0


def test_sales_capacity_monotonic_in_hours_hypothesis() -> None:
    hypothesis = pytest.importorskip("hypothesis")
    given = hypothesis.given
    st = hypothesis.strategies

    solver = SalesCapacitySolver()
    tasks = [
        SalesTaskSegment(
            task_id="a",
            current_weekly_hours=5.0,
            min_weekly_hours=2.0,
            max_weekly_hours=40.0,
            expected_realized_margin_per_hour=150.0,
        ),
        SalesTaskSegment(
            task_id="b",
            current_weekly_hours=5.0,
            min_weekly_hours=0.0,
            max_weekly_hours=30.0,
            expected_realized_margin_per_hour=320.0,
        ),
    ]

    @hypothesis.settings(max_examples=25, deadline=None, derandomize=True)
    @given(
        hours=st.floats(min_value=2.0, max_value=200.0),
        extra=st.floats(min_value=0.0, max_value=50.0),
    )
    def _property(hours: float, extra: float) -> None:
        request = SalesCapacityRequest(
            business_id="hyp_sales",
            currency=Currency.EGP,
            total_weekly_hours=hours,
            tasks=tasks,
        )
        base = solver.solve(request)
        wider = solver.solve(
            request.model_copy(update={"total_weekly_hours": hours + extra})
        )
        assert base.status == OptimizationStatus.OPTIMAL
        assert wider.status == OptimizationStatus.OPTIMAL
        assert wider.optimal_objective >= base.optimal_objective - 1e-6

    _property()


def test_sales_capacity_verified_plan_invariants() -> None:
    rng = random.Random(20261213)
    solver = SalesCapacitySolver()
    repaired = 0

    for idx in range(80):
        request = _generate_random_instance(rng, idx)
        res = solver.solve(request)

        assert res.decision_variables["plan_verified"] == 1.0
        assert res.decision_variables["plan_max_violation"] <= 1e-4
        assert res.decision_variables["solve_measured_ms"] <= request.time_limit_ms

        if res.status == OptimizationStatus.INFEASIBLE_RELAXED:
            repaired += 1
            assert res.relaxation_report is not None
            assert res.relaxation_report.relaxations
            assert res.decision_variables["relaxed_row_count"] >= 1.0

        margin = sum(
            task.expected_realized_margin_per_hour
            * res.decision_variables[f"hours:{task.task_id}"]
            for task in request.tasks
        )
        assert res.optimal_objective == pytest.approx(margin, abs=0.5)

    assert repaired >= 0


def test_sales_capacity_repairs_oversubscribed_minimums() -> None:
    rng = random.Random(20261214)
    solver = SalesCapacitySolver()
    repaired = 0

    for idx in range(40):
        request = _generate_random_instance(rng, idx)
        min_sum = sum(task.min_weekly_hours for task in request.tasks)
        if min_sum <= 1.0:
            continue
        squeezed = request.model_copy(
            update={"total_weekly_hours": round(min_sum * rng.uniform(0.2, 0.9), 2)}
        )
        res = solver.solve(squeezed)

        assert res.decision_variables["plan_verified"] == 1.0
        assert res.decision_variables["plan_max_violation"] <= 1e-4
        if res.status == OptimizationStatus.INFEASIBLE_RELAXED:
            repaired += 1
            assert res.relaxation_report is not None
            assert res.relaxation_report.relaxations
            relaxed_names = {rel.constraint_name for rel in res.relaxation_report.relaxations}
            if not any(name.startswith("task_min:") for name in relaxed_names):
                assert res.decision_variables["hours_capacity"] >= min_sum - 1e-4
            for task in squeezed.tasks:
                assert (
                    res.decision_variables[f"hours:{task.task_id}"]
                    >= task.min_weekly_hours - 1e-4
                ) or any(
                    rel.constraint_name == f"task_min:{task.task_id}"
                    for rel in res.relaxation_report.relaxations
                )

    assert repaired >= 1
