"""Backend parity: every model must return the same verified plan on HiGHS and OR-Tools."""

from __future__ import annotations

import numpy as np
import pytest

from core.contracts import (
    BudgetAllocationRequest,
    ChannelSpec,
    Currency,
    InventoryCashflowRequest,
    InventorySKUSpec,
    OptimizationStatus,
    PricingCandidateOffer,
    PricingProductMixRequest,
    ResponseSegment,
    SalesCapacityRequest,
    SalesTaskSegment,
)
from core.optimization import (
    BudgetAllocationSolver,
    InventoryCashflowSolver,
    PricingProductMixSolver,
    SalesCapacitySolver,
    is_backend_available,
    resolve_backend,
)
from core.optimization.base import BACKEND_ENV_VAR, ProblemFamily, SolverBackend
from core.optimization.models import _shared
from core.optimization.models._shared import (
    ElasticRow,
    MilpSpec,
    SolveStatus,
    run_lp,
    solve_elastic,
    solve_milp,
)

ORTOOLS_MILP_BACKENDS = [SolverBackend.ORTOOLS_SCIP, SolverBackend.ORTOOLS_CBC]
CVXPY_LP_BACKENDS = [SolverBackend.ORTOOLS_GLOP, SolverBackend.CVXPY]
_DUAL_TOL = 1e-4
_NEED_ORTOOLS = pytest.mark.skipif(
    not is_backend_available(SolverBackend.ORTOOLS_GLOP),
    reason="ortools is not installed in this environment",
)
_NEED_CVXPY = pytest.mark.skipif(
    not is_backend_available(SolverBackend.CVXPY),
    reason="cvxpy is not installed in this environment",
)


def _knapsack_spec() -> MilpSpec:
    return MilpSpec(
        c=np.array([-5.0, -4.0, -3.0]),
        integrality=np.array([1, 1, 1]),
        lower=np.zeros(3),
        upper=np.full(3, 10.0),
        a_ub=np.array([[2.0, 3.0, 1.0], [1.0, 0.0, 0.0]]),
        b_ub=np.array([9.0, 4.0]),
        row_names=("weight", "sku0_cap"),
    )


def _pricing_request() -> PricingProductMixRequest:
    return PricingProductMixRequest(
        business_id="biz_pricing_parity",
        currency=Currency.EGP,
        min_gross_margin_ratio=0.25,
        inventory_limits_by_sku={"SKU_TSHIRT": 400, "SKU_HOODIE": 150},
        candidate_offers=[
            PricingCandidateOffer(
                offer_id="tshirt_299",
                sku_id="SKU_TSHIRT",
                selling_price=299.0,
                unit_cost=150.0,
                expected_return_rate=0.12,
                expected_monthly_demand=520.0,
                is_current_offer=True,
            ),
            PricingCandidateOffer(
                offer_id="tshirt_349",
                sku_id="SKU_TSHIRT",
                selling_price=349.0,
                unit_cost=150.0,
                expected_return_rate=0.09,
                expected_monthly_demand=340.0,
            ),
            PricingCandidateOffer(
                offer_id="hoodie_599",
                sku_id="SKU_HOODIE",
                selling_price=599.0,
                unit_cost=330.0,
                expected_return_rate=0.15,
                expected_monthly_demand=210.0,
                is_current_offer=True,
            ),
        ],
    )


def _inventory_request() -> InventoryCashflowRequest:
    return InventoryCashflowRequest(
        business_id="biz_inventory_parity",
        currency=Currency.EGP,
        working_capital_limit=2000.0,
        skus=[
            InventorySKUSpec(
                sku_id="A",
                unit_purchase_cost=10.0,
                unit_contribution_margin=30.0,
                supplier_moq=100,
                max_order_qty=500,
                current_stock=0,
                expected_demand=500.0,
                stockout_penalty_per_unit=5.0,
                holding_cost_per_unit=2.0,
                storage_units_per_item=1.0,
                baseline_order_qty=100,
            ),
            InventorySKUSpec(
                sku_id="B",
                unit_purchase_cost=20.0,
                unit_contribution_margin=40.0,
                supplier_moq=50,
                max_order_qty=400,
                current_stock=0,
                expected_demand=300.0,
                stockout_penalty_per_unit=6.0,
                holding_cost_per_unit=3.0,
                storage_units_per_item=1.0,
                baseline_order_qty=50,
            ),
        ],
    )


def _sales_request() -> SalesCapacityRequest:
    return SalesCapacityRequest(
        business_id="biz_sales_parity",
        currency=Currency.EGP,
        total_weekly_hours=120.0,
        tasks=[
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
        ],
    )


def _unique_dual_lp() -> dict[str, object]:
    return {
        "c": np.array([-3.0, -2.0]),
        "a_ub": np.array([[1.0, 1.0], [1.0, 0.0], [0.0, 1.0]]),
        "b_ub": np.array([4.0, 2.0, 3.0]),
        "bounds": [(0.0, None), (0.0, None)],
        "time_limit_ms": 1000,
    }


def _unique_dual_sales_request() -> SalesCapacityRequest:
    return SalesCapacityRequest(
        business_id="biz_sales_unique_dual",
        currency=Currency.EGP,
        total_weekly_hours=100.0,
        tasks=[
            SalesTaskSegment(
                task_id="calls",
                current_weekly_hours=30.0,
                min_weekly_hours=0.0,
                max_weekly_hours=60.0,
                expected_realized_margin_per_hour=200.0,
            ),
            SalesTaskSegment(
                task_id="chats",
                current_weekly_hours=30.0,
                min_weekly_hours=0.0,
                max_weekly_hours=100.0,
                expected_realized_margin_per_hour=150.0,
            ),
        ],
    )


def _unique_dual_budget_request() -> BudgetAllocationRequest:
    return BudgetAllocationRequest(
        business_id="biz_budget_unique_dual",
        currency=Currency.USD,
        total_budget_max=600.0,
        fixed_monthly_costs=0.0,
        channels=[
            ChannelSpec(
                channel_id="search",
                current_spend=200.0,
                min_spend=0.0,
                max_spend=2000.0,
                net_margin_per_order=20.0,
                response_segments=[
                    ResponseSegment(max_spend=1000.0, marginal_orders_per_currency=0.08),
                    ResponseSegment(max_spend=1000.0, marginal_orders_per_currency=0.04),
                ],
            )
        ],
    )


def _degenerate_sales_request() -> SalesCapacityRequest:
    return _sales_request()


@_NEED_ORTOOLS
@pytest.mark.parametrize("backend", ORTOOLS_MILP_BACKENDS)
def test_milp_backends_return_the_same_verified_optimum(backend: SolverBackend) -> None:
    highs = solve_milp(_knapsack_spec(), 2000)
    ortools = solve_milp(_knapsack_spec(), 2000, backend)

    assert highs.status == SolveStatus.OPTIMAL
    assert ortools.status == SolveStatus.OPTIMAL
    assert ortools.check is not None and ortools.check.feasible
    assert ortools.objective == pytest.approx(highs.objective, abs=1e-6)


@_NEED_ORTOOLS
@pytest.mark.parametrize("backend", ORTOOLS_MILP_BACKENDS)
def test_ortools_maps_infeasible_and_unbounded_statuses(backend: SolverBackend) -> None:
    infeasible = MilpSpec(
        c=np.array([-1.0]),
        integrality=np.array([1]),
        lower=np.zeros(1),
        upper=np.array([np.inf]),
        a_ub=np.array([[1.0], [-1.0]]),
        b_ub=np.array([1.0, -2.0]),
        row_names=("at_most_one", "at_least_two"),
    )
    assert solve_milp(infeasible, 2000, backend).status == SolveStatus.INFEASIBLE

    unbounded = MilpSpec(
        c=np.array([-1.0]),
        integrality=np.array([1]),
        lower=np.array([1.0]),
        upper=np.array([np.inf]),
        a_ub=np.zeros((0, 1)),
        b_ub=np.zeros(0),
        row_names=(),
    )
    assert solve_milp(unbounded, 2000, backend).status == SolveStatus.UNBOUNDED


@_NEED_ORTOOLS
@pytest.mark.parametrize("backend", ORTOOLS_MILP_BACKENDS)
def test_ortools_snaps_fractional_integer_bounds(backend: SolverBackend) -> None:
    spec = MilpSpec(
        c=np.array([-1.0]),
        integrality=np.array([1]),
        lower=np.array([0.5]),
        upper=np.array([4.5]),
        a_ub=np.zeros((0, 1)),
        b_ub=np.zeros(0),
        row_names=(),
    )
    ortools = solve_milp(spec, 500, backend)

    assert ortools.status == SolveStatus.OPTIMAL
    assert float(ortools.x[0]) == pytest.approx(4.0)


def test_milp_rejects_an_lp_only_backend() -> None:
    with pytest.raises(RuntimeError, match="cannot solve a MILP"):
        solve_milp(_knapsack_spec(), 500, SolverBackend.ORTOOLS_GLOP)


@_NEED_ORTOOLS
def test_glop_reports_unbounded_instead_of_error() -> None:
    unbounded = dict(
        c=np.array([-1.0]),
        a_ub=np.array([[-1.0]]),
        b_ub=np.array([-1.0]),
        bounds=[(0.0, None)],
        time_limit_ms=500,
    )
    res = run_lp(backend=SolverBackend.ORTOOLS_GLOP, **unbounded)

    assert res.status == SolveStatus.UNBOUNDED
    assert run_lp(backend=SolverBackend.SCIPY_HIGHS, **unbounded).status == SolveStatus.UNBOUNDED


@_NEED_ORTOOLS
def test_glop_keeps_a_genuinely_infeasible_lp_infeasible() -> None:
    infeasible = dict(
        c=np.array([-1.0]),
        a_ub=np.array([[1.0], [-1.0]]),
        b_ub=np.array([1.0, -2.0]),
        bounds=[(0.0, None)],
        time_limit_ms=500,
    )
    res = run_lp(backend=SolverBackend.ORTOOLS_GLOP, **infeasible)

    assert res.status == SolveStatus.INFEASIBLE
    assert run_lp(backend=SolverBackend.SCIPY_HIGHS, **infeasible).status == SolveStatus.INFEASIBLE


@_NEED_ORTOOLS
def test_elastic_milp_relaxation_honours_the_selected_backend(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: list[SolverBackend] = []
    real_solve_milp = _shared.solve_milp

    def spy(spec: MilpSpec, time_limit_ms: int, backend: SolverBackend) -> object:
        seen.append(backend)
        return real_solve_milp(spec, time_limit_ms, backend)

    monkeypatch.setattr(_shared, "solve_milp", spy)
    plan = solve_elastic(
        objective=np.zeros(1),
        integrality=np.array([1]),
        lower=np.zeros(1),
        upper=np.array([10.0]),
        hard_rows=(),
        elastic_rows=(ElasticRow("cash", np.array([2.0]), 4.0, 1.0, "cash"),),
        time_limit_ms=500,
        backend=SolverBackend.ORTOOLS_SCIP,
    )

    assert seen == [SolverBackend.ORTOOLS_SCIP]
    assert plan.slacks["cash"] == pytest.approx(0.0)


@_NEED_ORTOOLS
def test_env_backend_picks_the_family_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(BACKEND_ENV_VAR, "ortools")

    assert resolve_backend(family=ProblemFamily.LP) == SolverBackend.ORTOOLS_GLOP
    assert resolve_backend(family=ProblemFamily.MILP) == SolverBackend.ORTOOLS_SCIP


@_NEED_ORTOOLS
def test_env_backend_rejects_a_backend_from_the_wrong_family(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv(BACKEND_ENV_VAR, "glop")

    with pytest.raises(RuntimeError, match="cannot solve a MILP"):
        resolve_backend(family=ProblemFamily.MILP)


def test_env_backend_rejects_an_unknown_name(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(BACKEND_ENV_VAR, "gurobi")

    with pytest.raises(RuntimeError, match=BACKEND_ENV_VAR):
        resolve_backend(family=ProblemFamily.LP)


@_NEED_ORTOOLS
@pytest.mark.parametrize("backend", ORTOOLS_MILP_BACKENDS)
def test_pricing_model_matches_across_backends(backend: SolverBackend) -> None:
    highs = PricingProductMixSolver().solve(_pricing_request())
    ortools = PricingProductMixSolver(backend=backend).solve(_pricing_request())

    assert ortools.status == highs.status == OptimizationStatus.OPTIMAL
    assert ortools.solver_backend == backend.value
    assert ortools.optimal_objective == pytest.approx(highs.optimal_objective, abs=0.01)
    assert ortools.decision_variables["plan_verified"] == 1.0


@_NEED_ORTOOLS
@pytest.mark.parametrize("backend", ORTOOLS_MILP_BACKENDS)
def test_inventory_model_matches_across_backends(backend: SolverBackend) -> None:
    highs = InventoryCashflowSolver().solve(_inventory_request())
    ortools = InventoryCashflowSolver(backend=backend).solve(_inventory_request())

    assert ortools.status == highs.status == OptimizationStatus.OPTIMAL
    assert ortools.solver_backend == backend.value
    assert ortools.optimal_objective == pytest.approx(highs.optimal_objective, abs=0.01)
    assert ortools.decision_variables["plan_verified"] == 1.0
    for sku in ("A", "B"):
        assert ortools.decision_variables[f"order_qty:{sku}"] == pytest.approx(
            highs.decision_variables[f"order_qty:{sku}"], abs=1e-6
        )


@_NEED_ORTOOLS
def test_sales_capacity_duals_match_across_backends() -> None:
    highs = SalesCapacitySolver(backend=SolverBackend.SCIPY_HIGHS).solve(_sales_request())
    glop = SalesCapacitySolver(backend=SolverBackend.ORTOOLS_GLOP).solve(_sales_request())

    assert glop.solver_backend == "ortools_glop"
    assert glop.optimal_objective == pytest.approx(highs.optimal_objective, abs=0.01)
    assert {sp.constraint_name: sp.dual_value for sp in glop.shadow_prices} == pytest.approx(
        {sp.constraint_name: sp.dual_value for sp in highs.shadow_prices}, abs=1e-6
    )


@pytest.mark.parametrize("backend", CVXPY_LP_BACKENDS)
def test_lp_backends_return_the_same_verified_optimum_and_duals(backend: SolverBackend) -> None:
    if not is_backend_available(backend):
        pytest.skip(f"backend '{backend.value}' is not installed in this environment")
    highs = run_lp(backend=SolverBackend.SCIPY_HIGHS, **_unique_dual_lp())
    other = run_lp(backend=backend, **_unique_dual_lp())

    assert highs.status == SolveStatus.OPTIMAL
    assert other.status == SolveStatus.OPTIMAL
    assert other.check is not None and other.check.feasible
    assert other.objective == pytest.approx(highs.objective, abs=1e-6)
    assert other.marginals is not None and highs.marginals is not None
    assert other.marginals == pytest.approx(highs.marginals, abs=_DUAL_TOL)


@_NEED_CVXPY
def test_cvxpy_milp_matches_the_highs_optimum() -> None:
    highs = solve_milp(_knapsack_spec(), 2000)
    cvxpy = solve_milp(_knapsack_spec(), 2000, SolverBackend.CVXPY)

    assert cvxpy.status == SolveStatus.OPTIMAL
    assert cvxpy.check is not None and cvxpy.check.feasible
    assert cvxpy.objective == pytest.approx(highs.objective, abs=1e-6)


@_NEED_CVXPY
def test_cvxpy_maps_infeasible_and_unbounded_statuses() -> None:
    infeasible = dict(
        c=np.array([-1.0]),
        a_ub=np.array([[1.0], [-1.0]]),
        b_ub=np.array([1.0, -2.0]),
        bounds=[(0.0, None)],
        time_limit_ms=1000,
    )
    assert run_lp(backend=SolverBackend.CVXPY, **infeasible).status == SolveStatus.INFEASIBLE

    unbounded = dict(
        c=np.array([-1.0]),
        a_ub=np.array([[-1.0]]),
        b_ub=np.array([-1.0]),
        bounds=[(0.0, None)],
        time_limit_ms=1000,
    )
    assert run_lp(backend=SolverBackend.CVXPY, **unbounded).status == SolveStatus.UNBOUNDED

    infeasible_milp = MilpSpec(
        c=np.array([-1.0]),
        integrality=np.array([1]),
        lower=np.zeros(1),
        upper=np.array([np.inf]),
        a_ub=np.array([[1.0], [-1.0]]),
        b_ub=np.array([1.0, -2.0]),
        row_names=("at_most_one", "at_least_two"),
    )
    assert (
        solve_milp(infeasible_milp, 2000, SolverBackend.CVXPY).status == SolveStatus.INFEASIBLE
    )


@_NEED_CVXPY
def test_cvxpy_snaps_fractional_integer_bounds() -> None:
    spec = MilpSpec(
        c=np.array([-1.0]),
        integrality=np.array([1]),
        lower=np.array([0.5]),
        upper=np.array([4.5]),
        a_ub=np.zeros((0, 1)),
        b_ub=np.zeros(0),
        row_names=(),
    )
    cvxpy = solve_milp(spec, 1000, SolverBackend.CVXPY)

    assert cvxpy.status == SolveStatus.OPTIMAL
    assert float(cvxpy.x[0]) == pytest.approx(4.0)


@_NEED_CVXPY
def test_env_backend_selects_cvxpy_for_both_families(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(BACKEND_ENV_VAR, "cvxpy")

    assert resolve_backend(family=ProblemFamily.LP) == SolverBackend.CVXPY
    assert resolve_backend(family=ProblemFamily.MILP) == SolverBackend.CVXPY


def test_budget_model_matches_across_backends() -> None:
    available = [b for b in CVXPY_LP_BACKENDS if is_backend_available(b)]
    if not available:
        pytest.skip("neither ortools nor cvxpy is installed in this environment")
    request = _unique_dual_budget_request()
    highs = BudgetAllocationSolver().solve(request)

    for backend in available:
        other = BudgetAllocationSolver(backend=backend).solve(request)
        assert other.status == highs.status == OptimizationStatus.OPTIMAL
        assert other.solver_backend == backend.value
        assert other.optimal_objective == pytest.approx(highs.optimal_objective, abs=0.01)
        assert other.decision_variables["plan_verified"] == 1.0
        assert {
            sp.constraint_name: sp.dual_value for sp in other.shadow_prices
        } == pytest.approx(
            {sp.constraint_name: sp.dual_value for sp in highs.shadow_prices}, abs=_DUAL_TOL
        )


@_NEED_CVXPY
def test_sales_capacity_duals_match_cvxpy_on_a_unique_dual_instance() -> None:
    request = _unique_dual_sales_request()
    highs = SalesCapacitySolver().solve(request)
    cvxpy = SalesCapacitySolver(backend=SolverBackend.CVXPY).solve(request)

    assert cvxpy.optimal_objective == pytest.approx(highs.optimal_objective, abs=0.01)
    assert {
        sp.constraint_name: sp.dual_value for sp in cvxpy.shadow_prices
    } == pytest.approx(
        {sp.constraint_name: sp.dual_value for sp in highs.shadow_prices}, abs=_DUAL_TOL
    )
    assert cvxpy.binding_constraints == highs.binding_constraints


@_NEED_CVXPY
def test_degenerate_lp_keeps_objective_and_value_function_parity() -> None:
    request = _degenerate_sales_request()
    highs = SalesCapacitySolver().solve(request)
    cvxpy = SalesCapacitySolver(backend=SolverBackend.CVXPY).solve(request)

    assert cvxpy.optimal_objective == pytest.approx(highs.optimal_objective, abs=0.01)
    assert {
        a.channel_id: a.expected_orders_optimal for a in cvxpy.allocations
    } == pytest.approx({a.channel_id: a.expected_orders_optimal for a in highs.allocations})

    for extra in (1.0, 5.0):
        hours = request.total_weekly_hours + extra
        widened = request.model_copy(update={"total_weekly_hours": hours})
        highs_wider = SalesCapacitySolver().solve(widened)
        cvxpy_wider = SalesCapacitySolver(backend=SolverBackend.CVXPY).solve(widened)
        assert (
            cvxpy_wider.optimal_objective - cvxpy.optimal_objective
        ) == pytest.approx(highs_wider.optimal_objective - highs.optimal_objective, abs=1e-3)


@_NEED_CVXPY
def test_cvxpy_pricing_and_inventory_models_match_highs() -> None:
    pricing_highs = PricingProductMixSolver().solve(_pricing_request())
    pricing_cvxpy = PricingProductMixSolver(backend=SolverBackend.CVXPY).solve(_pricing_request())
    assert pricing_cvxpy.status == pricing_highs.status == OptimizationStatus.OPTIMAL
    assert pricing_cvxpy.optimal_objective == pytest.approx(
        pricing_highs.optimal_objective, abs=0.01
    )
    assert pricing_cvxpy.decision_variables["plan_verified"] == 1.0

    inventory_highs = InventoryCashflowSolver().solve(_inventory_request())
    inventory_cvxpy = InventoryCashflowSolver(backend=SolverBackend.CVXPY).solve(
        _inventory_request()
    )
    assert inventory_cvxpy.status == inventory_highs.status == OptimizationStatus.OPTIMAL
    assert inventory_cvxpy.optimal_objective == pytest.approx(
        inventory_highs.optimal_objective, abs=0.01
    )
    for sku in ("A", "B"):
        assert inventory_cvxpy.decision_variables[f"order_qty:{sku}"] == pytest.approx(
            inventory_highs.decision_variables[f"order_qty:{sku}"], abs=1e-6
        )
