from __future__ import annotations

import numpy as np
import pytest
import scipy.optimize

from core.contracts import (
    Currency,
    InventoryCashflowRequest,
    InventorySKUSpec,
    OptimizationStatus,
    PricingCandidateOffer,
    PricingProductMixRequest,
    SalesCapacityRequest,
    SalesTaskSegment,
)
from core.optimization import (
    InventoryCashflowSolver,
    PricingProductMixSolver,
    SalesCapacitySolver,
)
from core.optimization.base import SolverBackend
from core.optimization.models import inventory_cashflow, pricing_product_mix, sales_capacity
from core.optimization.models._shared import (
    LpSolution,
    MilpSolution,
    MilpSpec,
    SensitivityTracker,
    SolveBudget,
    SolveStatus,
    check_vector,
    contract_status,
    run_lp,
    solve_milp,
)


class _FakeMilpResult:
    def __init__(
        self, status: int, x: list[float] | None, fun: float | None, message: str = ""
    ) -> None:
        self.status = status
        self.x = x
        self.fun = fun
        self.message = message
        self.mip_gap = 0.0


def _one_var_spec() -> MilpSpec:
    return MilpSpec(
        c=np.array([-1.0]),
        integrality=np.array([1]),
        lower=np.array([0.0]),
        upper=np.array([5.0]),
        a_ub=np.array([[1.0]]),
        b_ub=np.array([10.0]),
        row_names=("cap",),
    )


def _pricing_request(**overrides: object) -> PricingProductMixRequest:
    payload: dict[str, object] = {
        "business_id": "biz_core",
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


def _sales_request(total: float = 20.0) -> SalesCapacityRequest:
    return SalesCapacityRequest(
        business_id="biz_core_sales",
        currency=Currency.EGP,
        total_weekly_hours=total,
        tasks=[
            SalesTaskSegment(
                task_id="cod",
                current_weekly_hours=45.0,
                min_weekly_hours=20.0,
                max_weekly_hours=60.0,
                expected_realized_margin_per_hour=180.0,
            ),
            SalesTaskSegment(
                task_id="cart",
                current_weekly_hours=30.0,
                min_weekly_hours=0.0,
                max_weekly_hours=50.0,
                expected_realized_margin_per_hour=260.0,
            ),
            SalesTaskSegment(
                task_id="react",
                current_weekly_hours=25.0,
                min_weekly_hours=10.0,
                max_weekly_hours=40.0,
                expected_realized_margin_per_hour=120.0,
            ),
        ],
    )


def _inventory_request() -> InventoryCashflowRequest:
    return InventoryCashflowRequest(
        business_id="biz_core_inv",
        currency=Currency.EGP,
        working_capital_limit=2000.0,
        skus=[
            InventorySKUSpec(
                sku_id="A",
                unit_purchase_cost=10.0,
                unit_contribution_margin=30.0,
                max_order_qty=500,
                expected_demand=500.0,
                stockout_penalty_per_unit=5.0,
                holding_cost_per_unit=2.0,
                baseline_order_qty=100,
            )
        ],
    )


def test_check_vector_flags_each_violation_kind() -> None:
    base = {
        "c": np.array([1.0, 1.0]),
        "a_ub": np.array([[1.0, 1.0]]),
        "b_ub": np.array([1.0]),
        "lower": np.zeros(2),
        "upper": np.full(2, 5.0),
        "integrality": np.array([1, 0]),
    }

    row_violation = check_vector(**base, x=np.array([2.0, 0.5]))
    assert not row_violation.feasible
    assert "constraint" in row_violation.failures
    assert row_violation.row_violation == pytest.approx(1.5)

    bound_violation = check_vector(**base, x=np.array([6.0, 0.5]))
    assert not bound_violation.feasible
    assert "bound" in bound_violation.failures

    integrality_violation = check_vector(**base, x=np.array([0.5, 0.25]))
    assert not integrality_violation.feasible
    assert "integrality" in integrality_violation.failures
    assert integrality_violation.integrality_violation == pytest.approx(0.5)

    objective_mismatch = check_vector(**base, x=np.array([0.0, 0.0]), reported_objective=99.0)
    assert not objective_mismatch.feasible
    assert "objective_mismatch" in objective_mismatch.failures

    clean = check_vector(**base, x=np.array([1.0, 0.0]), reported_objective=1.0)
    assert clean.feasible
    assert clean.failures == ()


def test_solve_milp_rejects_an_optimal_claim_that_violates_a_constraint(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        scipy.optimize, "milp", lambda **_: _FakeMilpResult(0, [50.0], -50.0, "Optimal")
    )
    solution = solve_milp(_one_var_spec(), 200)

    assert solution.status == SolveStatus.ERROR
    assert solution.x is None
    assert "constraint" in solution.message


def test_solve_milp_rejects_a_fractional_integer_vector(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        scipy.optimize, "milp", lambda **_: _FakeMilpResult(0, [2.5], -2.5, "Optimal")
    )
    solution = solve_milp(_one_var_spec(), 200)

    assert solution.status == SolveStatus.ERROR
    assert "integrality" in solution.message


def test_solve_milp_rejects_an_objective_that_does_not_match_the_vector(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        scipy.optimize, "milp", lambda **_: _FakeMilpResult(0, [3.0], -99.0, "Optimal")
    )
    solution = solve_milp(_one_var_spec(), 200)

    assert solution.status == SolveStatus.ERROR
    assert "objective_mismatch" in solution.message


def test_solve_milp_accepts_a_valid_incumbent_as_feasible(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        scipy.optimize, "milp", lambda **_: _FakeMilpResult(1, [3.0], -3.0, "Time limit")
    )
    solution = solve_milp(_one_var_spec(), 200)

    assert solution.status == SolveStatus.FEASIBLE
    assert solution.has_plan
    assert solution.objective == pytest.approx(-3.0)
    assert solution.check is not None and solution.check.feasible


def test_solve_milp_distinguishes_infeasible_unbounded_and_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    infeasible = MilpSpec(
        c=np.array([-1.0]),
        integrality=np.array([1]),
        lower=np.array([5.0]),
        upper=np.array([6.0]),
        a_ub=np.array([[1.0]]),
        b_ub=np.array([1.0]),
        row_names=("cap",),
    )
    assert solve_milp(infeasible, 200).status == SolveStatus.INFEASIBLE

    unbounded = MilpSpec(
        c=np.array([-1.0]),
        integrality=np.array([0]),
        lower=np.array([0.0]),
        upper=np.array([np.inf]),
        a_ub=np.zeros((0, 1)),
        b_ub=np.zeros(0),
        row_names=(),
    )
    unbounded_solution = solve_milp(unbounded, 200)
    assert unbounded_solution.status == SolveStatus.UNBOUNDED
    assert not unbounded_solution.has_plan

    def _boom(**_: object) -> None:
        raise RuntimeError("backend exploded")

    monkeypatch.setattr(scipy.optimize, "milp", _boom)
    errored = solve_milp(_one_var_spec(), 200)
    assert errored.status == SolveStatus.ERROR
    assert "backend exploded" in errored.message


def test_contract_status_never_claims_optimal_for_a_failure() -> None:
    assert contract_status(SolveStatus.OPTIMAL) == OptimizationStatus.OPTIMAL
    assert contract_status(SolveStatus.FEASIBLE) == OptimizationStatus.FEASIBLE
    assert contract_status(SolveStatus.INFEASIBLE) == OptimizationStatus.INFEASIBLE
    assert contract_status(SolveStatus.UNBOUNDED) == OptimizationStatus.ERROR
    assert contract_status(SolveStatus.ERROR) == OptimizationStatus.ERROR


def test_run_lp_distinguishes_infeasible_from_error(monkeypatch: pytest.MonkeyPatch) -> None:
    infeasible = run_lp(
        backend=SolverBackend.SCIPY_HIGHS,
        c=np.array([-1.0]),
        a_ub=np.array([[1.0], [-1.0]]),
        b_ub=np.array([1.0, -5.0]),
        bounds=[(0.0, None)],
        time_limit_ms=200,
    )
    assert infeasible.status == SolveStatus.INFEASIBLE
    assert infeasible.x is None

    def _boom(**_: object) -> None:
        raise RuntimeError("lp exploded")

    monkeypatch.setattr(scipy.optimize, "linprog", _boom)
    errored = run_lp(
        backend=SolverBackend.SCIPY_HIGHS,
        c=np.array([-1.0]),
        a_ub=np.array([[1.0]]),
        b_ub=np.array([1.0]),
        bounds=[(0.0, None)],
        time_limit_ms=200,
    )
    assert errored.status == SolveStatus.ERROR
    assert "lp exploded" in errored.message


def test_solve_budget_keeps_the_whole_solve_inside_the_requested_window() -> None:
    budget = SolveBudget(total_ms=1500)
    first = budget.stage_ms(reserve_ms=60)
    assert 10 <= first <= 800
    assert budget.remaining_ms() <= 1500

    tight = SolveBudget(total_ms=10)
    assert tight.stage_ms(reserve_ms=60) == 10


def test_sensitivity_tracker_counts_unavailable_probes() -> None:
    exhausted = SensitivityTracker(budget=SolveBudget(total_ms=0), max_rows=4)
    assert not exhausted.can_probe()
    assert exhausted.probe(base_objective=0.0, solve_at=lambda _d: 1.0, delta=1.0) is None
    assert exhausted.decision_variables()["sensitivity_unmeasured_rows"] == 1.0

    failing = SensitivityTracker(budget=SolveBudget(total_ms=1500), max_rows=2)
    assert failing.probe(base_objective=0.0, solve_at=lambda _d: None, delta=1.0) is None
    assert failing.decision_variables()["sensitivity_unmeasured_rows"] == 1.0
    assert failing.decision_variables()["sensitivity_measured_rows"] == 0.0

    working = SensitivityTracker(budget=SolveBudget(total_ms=1500), max_rows=2)
    assert working.probe(
        base_objective=10.0, solve_at=lambda _d: 14.0, delta=2.0
    ) == pytest.approx(2.0)
    assert working.decision_variables()["sensitivity_measured_rows"] == 1.0


def test_unmeasured_shadow_price_is_omitted_and_counted_not_reported_as_zero() -> None:
    solver = PricingProductMixSolver()
    res = solver.solve(_pricing_request(time_limit_ms=10))

    assert res.status == OptimizationStatus.OPTIMAL
    assert res.decision_variables["sensitivity_unmeasured_rows"] >= 1.0
    names = {sp.constraint_name for sp in res.shadow_prices}
    assert "inventory_limit:S1" not in names
    assert "or:shadow:inventory_limit:S1" not in res.verified_number_pool()


def test_shadow_price_provenance_distinguishes_estimated_exact_and_inactive() -> None:
    pricing = PricingProductMixSolver().solve(_pricing_request(time_limit_ms=1500))
    pricing_rows = {sp.constraint_name: sp for sp in pricing.shadow_prices}
    assert pricing_rows["inventory_limit:S1"].unit_description.en.startswith(
        "Estimated by finite difference"
    )
    assert pricing_rows["min_gross_margin_ratio"].unit_description.en.startswith("Inactive")
    assert "inventory_limit:S1" in pricing.binding_constraints

    sales = SalesCapacitySolver().solve(_sales_request(total=120.0))
    sales_rows = {sp.constraint_name: sp for sp in sales.shadow_prices}
    assert sales_rows["total_weekly_hours"].unit_description.en.startswith(
        "Measured exact LP dual"
    )
    assert sales_rows["total_weekly_hours"].unit_description.ar


def test_solver_error_is_surfaced_as_error_not_infeasible(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def _error_milp(*_: object, **__: object) -> MilpSolution:
        return MilpSolution(SolveStatus.ERROR, None, None, "boom")

    monkeypatch.setattr(pricing_product_mix, "solve_milp", _error_milp)
    monkeypatch.setattr(inventory_cashflow, "solve_milp", _error_milp)

    pricing = PricingProductMixSolver().solve(_pricing_request())
    assert pricing.status == OptimizationStatus.ERROR
    assert pricing.relaxation_report is not None
    assert pricing.relaxation_report.reason.en and pricing.relaxation_report.reason.ar
    assert pricing.decision_variables["plan_verified"] == 0.0
    assert pricing.optimal_objective == pricing.baseline_objective

    inventory = InventoryCashflowSolver().solve(_inventory_request())
    assert inventory.status == OptimizationStatus.ERROR
    assert inventory.relaxation_report is not None
    assert inventory.relaxation_report.reason.ar

    monkeypatch.setattr(
        sales_capacity,
        "run_lp",
        lambda **_: LpSolution(SolveStatus.ERROR, None, None, None, None, "lp boom"),
    )
    sales = SalesCapacitySolver().solve(_sales_request(total=120.0))
    assert sales.status == OptimizationStatus.ERROR
    assert sales.relaxation_report is not None
    assert sales.relaxation_report.reason.en


def test_strict_infeasibility_without_a_repair_is_not_reported_as_relaxed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        pricing_product_mix,
        "solve_milp",
        lambda *_, **__: MilpSolution(SolveStatus.INFEASIBLE, None, None, "infeasible"),
    )
    res = PricingProductMixSolver().solve(_pricing_request())
    assert res.status == OptimizationStatus.INFEASIBLE
    assert res.relaxation_report is not None
    assert res.decision_variables["plan_verified"] == 0.0


def test_whole_solve_including_sensitivity_stays_inside_the_time_limit() -> None:
    offers = [
        PricingCandidateOffer(
            offer_id=f"o{i}",
            sku_id=f"S{i}",
            selling_price=100.0 + i,
            unit_cost=40.0,
            expected_monthly_demand=400.0,
            is_current_offer=True,
        )
        for i in range(6)
    ]
    request = PricingProductMixRequest(
        business_id="biz_budget",
        currency=Currency.EGP,
        min_gross_margin_ratio=0.2,
        inventory_limits_by_sku={f"S{i}": 150 for i in range(6)},
        candidate_offers=offers,
        time_limit_ms=1500,
    )
    res = PricingProductMixSolver().solve(request)

    assert res.status == OptimizationStatus.OPTIMAL
    assert res.decision_variables["solve_measured_ms"] <= 1500.0
    assert res.solve_time_ms < 2000.0
    assert res.decision_variables["sensitivity_measured_rows"] == 4.0
    assert res.decision_variables["sensitivity_unmeasured_rows"] == 2.0


def test_repaired_plan_is_verified_before_it_is_reported() -> None:
    request = _sales_request(total=20.0)
    res = SalesCapacitySolver().solve(request)

    assert res.status == OptimizationStatus.INFEASIBLE_RELAXED
    assert res.decision_variables["plan_verified"] == 1.0
    assert res.decision_variables["plan_max_violation"] <= 1e-4
    assert res.decision_variables["relaxed_row_count"] >= 1.0
    hours = {
        task.task_id: res.decision_variables[f"hours:{task.task_id}"] for task in request.tasks
    }
    assert sum(hours.values()) == pytest.approx(30.0)
