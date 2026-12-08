"""Model #1: Optimal Marketing Budget & Channel Allocation (Piecewise-Linear Concave LP).

Mathematical Formulation:
    Variables:
        x_{c,s} in [l_{c,s}, u_{c,s}]  — spend in channel c, diminishing-returns bracket s
        where lower bounds l_{c,s} greedily lock channel c's mandatory min_spend from
        segment 0 upward. Because slopes r_{c,s} are monotonically non-increasing, this
        prefix lock guarantees exact segment-filling order in pure LP (zero integrality
        gap AND exact LP dual values / shadow prices for every resource constraint).

    Objective (maximize monthly net profit):
        max  sum_{c,s} (m_c * r_{c,s} - 1) * x_{c,s} - F_fixed

    Subject to:
        (1) Budget ceiling:          sum_{c,s} x_{c,s} <= B_max
        (2) Working capital (opt):   sum_{c,s} (1 + w_c * r_{c,s}) * x_{c,s} <= W_cash
        (3) Fulfilment cap (opt):    sum_{c,s} r_{c,s} * x_{c,s} <= K_orders
        (4) Channel max spend:       sum_s x_{c,s} <= max_spend_c   for all c
        (5) Target profit (opt):     sum_{c,s} (m_c * r_{c,s} - 1) * x_{c,s} - F_fixed >= T_profit

    Infeasibility Handling:
        If the strict LP is infeasible (either due to an unreachable profit target or
        conflicting minimums/ceilings), an Elastic Slack Variable LP automatically computes
        the minimum constraint relaxations and returns `OptimizationStatus.INFEASIBLE_RELAXED`.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy.optimize import linprog

from core.contracts.optimization import (
    BudgetAllocationRequest,
    ChannelAllocation,
    ConstraintRelaxation,
    OptimizationModelName,
    OptimizationResult,
    OptimizationStatus,
    ShadowPrice,
)
from core.optimization.base import BaseOptimizationSolver, SolverBackend
from core.optimization.infeasibility import (
    build_constraint_relaxation,
    build_structural_infeasible_report,
    build_target_infeasible_report,
    constraint_unit_description,
)

_EPS = 1e-6


@dataclass(frozen=True)
class _LPResult:
    success: bool
    x: np.ndarray | None
    fun: float | None
    ineq_marginals: np.ndarray | None
    ineq_residuals: np.ndarray | None


@dataclass(frozen=True)
class _SegmentVar:
    var_idx: int
    channel_idx: int
    channel_id: str
    seg_idx: int
    lb: float
    ub: float
    rate: float  # marginal_orders_per_currency
    net_margin: float
    working_capital_per_order: float


def _build_segment_variables(request: BudgetAllocationRequest) -> list[_SegmentVar]:
    """Flatten concave channel brackets into LP variables with prefix-locked min_spend."""
    variables: list[_SegmentVar] = []
    var_idx = 0

    for c_idx, ch in enumerate(request.channels):
        remaining_cap = ch.max_spend
        remaining_min = ch.min_spend

        for s_idx, seg in enumerate(ch.response_segments):
            if remaining_cap <= 1e-12:
                break
            width = min(seg.max_spend, remaining_cap)
            locked = min(remaining_min, width)

            variables.append(
                _SegmentVar(
                    var_idx=var_idx,
                    channel_idx=c_idx,
                    channel_id=ch.channel_id,
                    seg_idx=s_idx,
                    lb=locked,
                    ub=width,
                    rate=seg.marginal_orders_per_currency,
                    net_margin=ch.net_margin_per_order,
                    working_capital_per_order=ch.working_capital_per_order,
                )
            )
            var_idx += 1
            remaining_cap -= width
            remaining_min = max(0.0, remaining_min - locked)

    return variables


def _solve_lp_scipy_highs(
    *,
    c: np.ndarray,
    a_ub: np.ndarray,
    b_ub: np.ndarray,
    bounds: list[tuple[float, float | None]],
    time_limit_ms: int,
) -> _LPResult:
    """Solve LP via SciPy HiGHS returning primal values, dual marginals, and slacks."""
    res = linprog(
        c=c,
        A_ub=a_ub if len(b_ub) > 0 else None,
        b_ub=b_ub if len(b_ub) > 0 else None,
        bounds=bounds,
        method="highs",
        options={"time_limit": max(0.01, time_limit_ms / 1000.0)},
    )
    if not res.success or res.x is None:
        return _LPResult(False, None, None, None, None)

    marginals = (
        np.asarray(res.ineqlin.marginals, dtype=float)
        if res.ineqlin is not None and res.ineqlin.marginals is not None
        else np.zeros(len(b_ub), dtype=float)
    )
    residuals = (
        np.asarray(res.ineqlin.residual, dtype=float)
        if res.ineqlin is not None and res.ineqlin.residual is not None
        else np.zeros(len(b_ub), dtype=float)
    )
    return _LPResult(True, np.asarray(res.x, dtype=float), float(res.fun), marginals, residuals)


def _solve_lp_ortools_glop(
    *,
    c: np.ndarray,
    a_ub: np.ndarray,
    b_ub: np.ndarray,
    bounds: list[tuple[float, float | None]],
    time_limit_ms: int,
) -> _LPResult:
    """Solve LP via Google OR-Tools GLOP (optional backend when `ortools` is installed)."""
    from ortools.linear_solver import pywraplp  # type: ignore[import-not-found]

    solver = pywraplp.Solver.CreateSolver("GLOP")
    if solver is None:
        return _LPResult(False, None, None, None, None)
    solver.SetTimeLimit(int(time_limit_ms))

    inf = solver.infinity()
    vars_lp = [
        solver.NumVar(lb, inf if ub is None else ub, f"x_{i}")
        for i, (lb, ub) in enumerate(bounds)
    ]

    constraints = []
    for row_idx in range(len(b_ub)):
        ct = solver.Constraint(-inf, float(b_ub[row_idx]), f"c_{row_idx}")
        for col_idx, coeff in enumerate(a_ub[row_idx]):
            if abs(coeff) > 1e-15:
                ct.SetCoefficient(vars_lp[col_idx], float(coeff))
        constraints.append(ct)

    obj = solver.Objective()
    for col_idx, coeff in enumerate(c):
        obj.SetCoefficient(vars_lp[col_idx], float(coeff))
    obj.SetMinimization()

    status = solver.Solve()
    if status != pywraplp.Solver.OPTIMAL:
        return _LPResult(False, None, None, None, None)

    x = np.array([v.solution_value() for v in vars_lp], dtype=float)
    marginals = np.array([ct.dual_value() for ct in constraints], dtype=float)
    residuals = b_ub - (a_ub @ x) if len(b_ub) > 0 else np.zeros(0, dtype=float)
    return _LPResult(True, x, float(obj.Value()), marginals, residuals)


class BudgetAllocationSolver(BaseOptimizationSolver[BudgetAllocationRequest]):
    """Optimal marketing budget & channel allocation solver (LP + Elastic Relaxation)."""

    model_name = OptimizationModelName.BUDGET_ALLOCATION

    def _run_lp(
        self,
        *,
        c: np.ndarray,
        a_ub: np.ndarray,
        b_ub: np.ndarray,
        bounds: list[tuple[float, float | None]],
        time_limit_ms: int,
    ) -> _LPResult:
        if self.backend == SolverBackend.ORTOOLS_GLOP:
            return _solve_lp_ortools_glop(
                c=c, a_ub=a_ub, b_ub=b_ub, bounds=bounds, time_limit_ms=time_limit_ms
            )
        return _solve_lp_scipy_highs(
            c=c, a_ub=a_ub, b_ub=b_ub, bounds=bounds, time_limit_ms=time_limit_ms
        )

    def _build_base_lp_matrices(
        self,
        request: BudgetAllocationRequest,
        seg_vars: list[_SegmentVar],
        *,
        include_profit_target: bool,
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray, list[str], list[tuple[float, float | None]]]:
        n = len(seg_vars)
        # Minimization objective: c_i = 1 - m_c * r_{c,s}
        c_vec = np.array([1.0 - v.net_margin * v.rate for v in seg_vars], dtype=float)
        bounds: list[tuple[float, float | None]] = [(v.lb, v.ub) for v in seg_vars]

        rows: list[np.ndarray] = []
        rhs: list[float] = []
        names: list[str] = []

        # (1) Total budget ceiling
        rows.append(np.ones(n, dtype=float))
        rhs.append(request.total_budget_max)
        names.append("total_budget_max")

        # (2) Working capital constraint (ad spend + upfront inventory/shipping per order)
        if request.working_capital_limit is not None:
            wc_row = np.array(
                [1.0 + v.working_capital_per_order * v.rate for v in seg_vars], dtype=float
            )
            rows.append(wc_row)
            rhs.append(request.working_capital_limit)
            names.append("working_capital_limit")

        # (3) Fulfilment capacity constraint
        if request.monthly_fulfilment_capacity_orders is not None:
            cap_row = np.array([v.rate for v in seg_vars], dtype=float)
            rows.append(cap_row)
            rhs.append(request.monthly_fulfilment_capacity_orders)
            names.append("monthly_fulfilment_capacity_orders")

        # (4) Explicit per-channel max_spend rows (yields exact channel-cap shadow prices)
        for c_idx, ch in enumerate(request.channels):
            ch_row = np.array(
                [1.0 if v.channel_idx == c_idx else 0.0 for v in seg_vars], dtype=float
            )
            rows.append(ch_row)
            rhs.append(ch.max_spend)
            names.append(f"channel_max:{ch.channel_id}")

        # (5) Optional target net profit floor
        if include_profit_target and request.target_min_net_profit is not None:
            # sum (1 - m_c * r_{c,s}) x <= -(target + fixed_costs)
            rows.append(c_vec.copy())
            rhs.append(-(request.target_min_net_profit + request.fixed_monthly_costs))
            names.append("target_min_net_profit")

        a_ub = np.vstack(rows) if rows else np.zeros((0, n), dtype=float)
        b_ub = np.array(rhs, dtype=float)
        return c_vec, a_ub, b_ub, names, bounds

    def _compute_baseline(
        self, request: BudgetAllocationRequest
    ) -> tuple[float, dict[str, tuple[float, float]]]:
        """Evaluate user's current allocation deterministically."""
        per_channel: dict[str, tuple[float, float]] = {}
        gross_contrib = 0.0
        for ch in request.channels:
            orders_cur = ch.expected_orders_at_spend(ch.current_spend)
            profit_cur = ch.net_margin_per_order * orders_cur - ch.current_spend
            per_channel[ch.channel_id] = (orders_cur, profit_cur)
            gross_contrib += profit_cur
        return gross_contrib - request.fixed_monthly_costs, per_channel

    def _build_allocations(
        self,
        request: BudgetAllocationRequest,
        seg_vars: list[_SegmentVar],
        x: np.ndarray,
        baseline_map: dict[str, tuple[float, float]],
    ) -> tuple[list[ChannelAllocation], dict[str, float]]:
        allocations: list[ChannelAllocation] = []
        decision_vars: dict[str, float] = {}

        for c_idx, ch in enumerate(request.channels):
            opt_spend = float(sum(x[v.var_idx] for v in seg_vars if v.channel_idx == c_idx))
            opt_spend = max(0.0, opt_spend)
            # Evaluate via canonical concave curve to avoid any equal-slope segment ambiguity
            orders_opt = ch.expected_orders_at_spend(opt_spend)
            profit_opt = ch.net_margin_per_order * orders_opt - opt_spend
            orders_cur, profit_cur = baseline_map[ch.channel_id]

            allocations.append(
                ChannelAllocation(
                    channel_id=ch.channel_id,
                    current_spend=round(ch.current_spend, 2),
                    optimal_spend=round(opt_spend, 2),
                    delta_spend=round(opt_spend - ch.current_spend, 2),
                    expected_orders_current=round(orders_cur, 2),
                    expected_orders_optimal=round(orders_opt, 2),
                    expected_profit_contribution_current=round(profit_cur, 2),
                    expected_profit_contribution_optimal=round(profit_opt, 2),
                )
            )
            decision_vars[f"spend:{ch.channel_id}"] = round(opt_spend, 4)

        return allocations, decision_vars

    def _extract_shadow_prices(
        self,
        request: BudgetAllocationRequest,
        names: list[str],
        lp_res: _LPResult,
    ) -> tuple[list[ShadowPrice], list[str]]:
        assert lp_res.ineq_marginals is not None and lp_res.ineq_residuals is not None
        shadow_prices: list[ShadowPrice] = []
        binding: list[str] = []

        for idx, name in enumerate(names):
            if name == "target_min_net_profit":
                continue
            # Minimization marginal <= 0 -> maximization shadow price = -marginal >= 0
            dual_val = max(0.0, -float(lp_res.ineq_marginals[idx]))
            slack = max(0.0, float(lp_res.ineq_residuals[idx]))
            is_binding = (slack <= 1e-4) and (dual_val > _EPS)
            if is_binding:
                binding.append(name)
            shadow_prices.append(
                ShadowPrice(
                    constraint_name=name,
                    is_binding=is_binding,
                    dual_value=round(dual_val, 6),
                    slack=round(slack, 4),
                    unit_description=constraint_unit_description(name, request.currency),
                )
            )

        return shadow_prices, binding

    def _solve_elastic_relaxation(
        self,
        request: BudgetAllocationRequest,
        seg_vars: list[_SegmentVar],
        *,
        enforce_target_profit: bool,
    ) -> tuple[np.ndarray | None, list[ConstraintRelaxation]]:
        """Solve Elastic Slack Variable LP to quantify minimum constraint relaxations."""
        n_x = len(seg_vars)
        c_profit = np.array([1.0 - v.net_margin * v.rate for v in seg_vars], dtype=float)

        # Track relaxable constraints: (name, base_row_x, rhs_val, slack_weight)
        relaxable: list[tuple[str, np.ndarray, float, float]] = [
            (
                "total_budget_max",
                np.ones(n_x, dtype=float),
                request.total_budget_max,
                1.0 / max(request.total_budget_max, 1.0),
            )
        ]
        if request.working_capital_limit is not None:
            relaxable.append(
                (
                    "working_capital_limit",
                    np.array([1.0 + v.working_capital_per_order * v.rate for v in seg_vars]),
                    request.working_capital_limit,
                    1.0 / max(request.working_capital_limit, 1.0),
                )
            )
        if request.monthly_fulfilment_capacity_orders is not None:
            relaxable.append(
                (
                    "monthly_fulfilment_capacity_orders",
                    np.array([v.rate for v in seg_vars]),
                    request.monthly_fulfilment_capacity_orders,
                    1.0 / max(request.monthly_fulfilment_capacity_orders, 1.0),
                )
            )
        if enforce_target_profit and request.target_min_net_profit is not None:
            # High penalty so solver expands resources first before accepting profit shortfall
            relaxable.append(
                (
                    "target_min_net_profit",
                    c_profit.copy(),
                    -(request.target_min_net_profit + request.fixed_monthly_costs),
                    1e4 / max(abs(request.target_min_net_profit), 1.0),
                )
            )

        n_slacks = len(relaxable)
        n_total = n_x + n_slacks

        c_elastic = np.zeros(n_total, dtype=float)
        for s_idx, (_, _, _, weight) in enumerate(relaxable):
            c_elastic[n_x + s_idx] = weight

        rows: list[np.ndarray] = []
        rhs: list[float] = []
        for s_idx, (_, row_x, b_val, _) in enumerate(relaxable):
            full_row = np.zeros(n_total, dtype=float)
            full_row[:n_x] = row_x
            full_row[n_x + s_idx] = -1.0  # a^T x - slack <= b
            rows.append(full_row)
            rhs.append(b_val)

        # Keep channel_max caps hard (represents modeled market saturation ceiling)
        for c_idx, ch in enumerate(request.channels):
            full_row = np.zeros(n_total, dtype=float)
            for v in seg_vars:
                if v.channel_idx == c_idx:
                    full_row[v.var_idx] = 1.0
            rows.append(full_row)
            rhs.append(ch.max_spend)

        bounds: list[tuple[float, float | None]] = [(v.lb, v.ub) for v in seg_vars] + [
            (0.0, None) for _ in range(n_slacks)
        ]

        elastic_res = self._run_lp(
            c=c_elastic,
            a_ub=np.vstack(rows),
            b_ub=np.array(rhs, dtype=float),
            bounds=bounds,
            time_limit_ms=request.time_limit_ms,
        )
        if not elastic_res.success or elastic_res.x is None:
            return None, []

        x_sol = elastic_res.x[:n_x]
        slacks = elastic_res.x[n_x:]

        relaxations: list[ConstraintRelaxation] = []
        for s_idx, (name, _, _, _) in enumerate(relaxable):
            slack_val = float(slacks[s_idx])
            if slack_val <= 1e-4:
                continue
            if name == "total_budget_max":
                cur_lim = request.total_budget_max
            elif name == "working_capital_limit":
                assert request.working_capital_limit is not None
                cur_lim = request.working_capital_limit
            elif name == "monthly_fulfilment_capacity_orders":
                assert request.monthly_fulfilment_capacity_orders is not None
                cur_lim = request.monthly_fulfilment_capacity_orders
            else:
                assert request.target_min_net_profit is not None
                cur_lim = request.target_min_net_profit

            relaxations.append(
                build_constraint_relaxation(
                    constraint_name=name,
                    current_limit=cur_lim,
                    required_relaxation=slack_val,
                    currency=request.currency,
                )
            )
        return x_sol, relaxations

    @staticmethod
    def _compute_uplift_pct(baseline: float, optimal: float) -> float:
        uplift = optimal - baseline
        if abs(baseline) > 1e-6:
            return round((uplift / abs(baseline)) * 100.0, 2)
        if uplift > 1e-6:
            return 100.0
        if uplift < -1e-6:
            return -100.0
        return 0.0

    def _solve_impl(self, request: BudgetAllocationRequest) -> OptimizationResult:
        seg_vars = _build_segment_variables(request)
        baseline_obj, baseline_map = self._compute_baseline(request)

        # Step 1: Solve structural LP (without target_min_net_profit row so dual values
        # on resource constraints are never polluted by an objective-collinear row).
        c_vec, a_ub, b_ub, names, bounds = self._build_base_lp_matrices(
            request, seg_vars, include_profit_target=False
        )
        struct_res = self._run_lp(
            c=c_vec, a_ub=a_ub, b_ub=b_ub, bounds=bounds, time_limit_ms=request.time_limit_ms
        )

        if struct_res.success and struct_res.x is not None and struct_res.fun is not None:
            opt_obj = -struct_res.fun - request.fixed_monthly_costs
            allocs, decision_vars = self._build_allocations(
                request, seg_vars, struct_res.x, baseline_map
            )
            shadow_prices, binding = self._extract_shadow_prices(request, names, struct_res)
            uplift = opt_obj - baseline_obj

            # Subcase A1: No profit target, or target is achievable under current constraints
            if (
                request.target_min_net_profit is None
                or opt_obj >= request.target_min_net_profit - 1e-5
            ):
                return OptimizationResult(
                    model_name=self.model_name,
                    solver_backend=self.backend.value,
                    status=OptimizationStatus.OPTIMAL,
                    currency=request.currency,
                    solve_time_ms=0.0,
                    baseline_objective=round(baseline_obj, 2),
                    optimal_objective=round(opt_obj, 2),
                    objective_uplift=round(uplift, 2),
                    objective_uplift_pct=self._compute_uplift_pct(baseline_obj, opt_obj),
                    allocations=allocs,
                    decision_variables=decision_vars,
                    shadow_prices=shadow_prices,
                    binding_constraints=binding,
                )

            # Subcase A2: Profit target exceeds max achievable profit -> Elastic Relaxation
            _, relaxations = self._solve_elastic_relaxation(
                request, seg_vars, enforce_target_profit=True
            )
            report = build_target_infeasible_report(
                target_profit=request.target_min_net_profit,
                best_achievable=opt_obj,
                relaxations=relaxations,
                currency=request.currency,
            )
            return OptimizationResult(
                model_name=self.model_name,
                solver_backend=self.backend.value,
                status=OptimizationStatus.INFEASIBLE_RELAXED,
                currency=request.currency,
                solve_time_ms=0.0,
                baseline_objective=round(baseline_obj, 2),
                optimal_objective=round(opt_obj, 2),
                objective_uplift=round(uplift, 2),
                objective_uplift_pct=self._compute_uplift_pct(baseline_obj, opt_obj),
                allocations=allocs,
                decision_variables=decision_vars,
                shadow_prices=shadow_prices,
                binding_constraints=binding,
                relaxation_report=report,
            )

        # Step 2: Structural infeasibility (e.g., sum(min_spend) > total_budget_max)
        x_relaxed, relaxations = self._solve_elastic_relaxation(
            request, seg_vars, enforce_target_profit=False
        )
        if x_relaxed is not None:
            opt_obj = float(-np.dot(c_vec, x_relaxed)) - request.fixed_monthly_costs
            allocs, decision_vars = self._build_allocations(
                request, seg_vars, x_relaxed, baseline_map
            )
            report = build_structural_infeasible_report(relaxations=relaxations)
            uplift = opt_obj - baseline_obj
            return OptimizationResult(
                model_name=self.model_name,
                solver_backend=self.backend.value,
                status=OptimizationStatus.INFEASIBLE_RELAXED,
                currency=request.currency,
                solve_time_ms=0.0,
                baseline_objective=round(baseline_obj, 2),
                optimal_objective=round(opt_obj, 2),
                objective_uplift=round(uplift, 2),
                objective_uplift_pct=self._compute_uplift_pct(baseline_obj, opt_obj),
                allocations=allocs,
                decision_variables=decision_vars,
                relaxation_report=report,
            )

        return OptimizationResult(
            model_name=self.model_name,
            solver_backend=self.backend.value,
            status=OptimizationStatus.INFEASIBLE,
            currency=request.currency,
            solve_time_ms=0.0,
            baseline_objective=round(baseline_obj, 2),
            optimal_objective=round(baseline_obj, 2),
            objective_uplift=0.0,
            objective_uplift_pct=0.0,
        )
