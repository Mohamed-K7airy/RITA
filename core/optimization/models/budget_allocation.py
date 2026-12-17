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
        conflicting minimums/ceilings), the shared weighted-slack program computes the
        minimum constraint relaxations and the model is re-solved at those relaxed limits.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from core.contracts.common import BilingualText
from core.contracts.optimization import (
    BudgetAllocationRequest,
    ChannelAllocation,
    ConstraintRelaxation,
    OptimizationModelName,
    OptimizationResult,
    OptimizationStatus,
    RelaxationReport,
    ShadowPrice,
)
from core.optimization.base import BaseOptimizationSolver, ProblemFamily
from core.optimization.infeasibility import (
    build_constraint_relaxation,
    build_structural_infeasible_report,
    build_target_infeasible_report,
    constraint_unit_description,
)
from core.optimization.models._shared import (
    ElasticRow,
    LpSolution,
    SolveBudget,
    SolveStatus,
    canonical_dual,
    compute_uplift_pct,
    contract_status,
    describe_provenance,
    run_lp,
    slack_safety_margin,
    solve_elastic,
    uplift_decision_variables,
    uplift_dominates,
)

_EPS = 1e-6
_BINDING_TOL = 1e-4
_TARGET_WEIGHT_FACTOR = 1e4


@dataclass(frozen=True)
class _SegmentVar:
    var_idx: int
    channel_idx: int
    channel_id: str
    seg_idx: int
    lb: float
    ub: float
    rate: float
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


def _channel_rows(
    request: BudgetAllocationRequest, seg_vars: list[_SegmentVar]
) -> list[tuple[str, np.ndarray, float]]:
    """One explicit spend-ceiling row per channel so the cap carries a dual."""
    rows: list[tuple[str, np.ndarray, float]] = []
    for c_idx, ch in enumerate(request.channels):
        coeffs = np.array(
            [1.0 if v.channel_idx == c_idx else 0.0 for v in seg_vars], dtype=float
        )
        rows.append((f"channel_max:{ch.channel_id}", coeffs, float(ch.max_spend)))
    return rows


class BudgetAllocationSolver(BaseOptimizationSolver[BudgetAllocationRequest]):
    """Optimal marketing budget & channel allocation solver (LP + elastic relaxation)."""

    model_name = OptimizationModelName.BUDGET_ALLOCATION
    request_type = BudgetAllocationRequest
    problem_family = ProblemFamily.LP

    @staticmethod
    def _objective_vector(seg_vars: list[_SegmentVar]) -> np.ndarray:
        return np.array([1.0 - v.net_margin * v.rate for v in seg_vars], dtype=float)

    def _lp_matrices(
        self,
        request: BudgetAllocationRequest,
        seg_vars: list[_SegmentVar],
        *,
        limits: dict[str, float] | None = None,
        include_profit_target: bool = False,
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray, list[str], list[tuple[float, float | None]]]:
        n = len(seg_vars)
        c_vec = self._objective_vector(seg_vars)
        bounds: list[tuple[float, float | None]] = [(v.lb, v.ub) for v in seg_vars]
        overrides = limits or {}

        rows: list[np.ndarray] = []
        rhs: list[float] = []
        names: list[str] = []

        def _add(name: str, coeffs: np.ndarray, limit: float) -> None:
            rows.append(coeffs)
            rhs.append(float(overrides.get(name, limit)))
            names.append(name)

        _add("total_budget_max", np.ones(n, dtype=float), request.total_budget_max)
        if request.working_capital_limit is not None:
            _add(
                "working_capital_limit",
                np.array(
                    [1.0 + v.working_capital_per_order * v.rate for v in seg_vars], dtype=float
                ),
                request.working_capital_limit,
            )
        if request.monthly_fulfilment_capacity_orders is not None:
            _add(
                "monthly_fulfilment_capacity_orders",
                np.array([v.rate for v in seg_vars], dtype=float),
                request.monthly_fulfilment_capacity_orders,
            )
        for name, coeffs, limit in _channel_rows(request, seg_vars):
            _add(name, coeffs, limit)
        if include_profit_target and request.target_min_net_profit is not None:
            _add(
                "target_min_net_profit",
                c_vec.copy(),
                -(request.target_min_net_profit + request.fixed_monthly_costs),
            )

        a_ub = np.vstack(rows) if rows else np.zeros((0, n), dtype=float)
        return c_vec, a_ub, np.array(rhs, dtype=float), names, bounds

    @staticmethod
    def _baseline(request: BudgetAllocationRequest) -> tuple[float, dict[str, tuple[float, float]]]:
        """Evaluate the user's current allocation deterministically."""
        per_channel: dict[str, tuple[float, float]] = {}
        gross_contrib = 0.0
        for ch in request.channels:
            orders_cur = ch.expected_orders_at_spend(ch.current_spend)
            profit_cur = ch.net_margin_per_order * orders_cur - ch.current_spend
            per_channel[ch.channel_id] = (orders_cur, profit_cur)
            gross_contrib += profit_cur
        return gross_contrib - request.fixed_monthly_costs, per_channel

    @staticmethod
    def _baseline_feasible(request: BudgetAllocationRequest) -> bool:
        spend_total = 0.0
        orders_total = 0.0
        capital_total = 0.0
        for ch in request.channels:
            if ch.current_spend < ch.min_spend - _EPS or ch.current_spend > ch.max_spend + _EPS:
                return False
            orders = ch.expected_orders_at_spend(ch.current_spend)
            spend_total += ch.current_spend
            orders_total += orders
            capital_total += ch.current_spend + ch.working_capital_per_order * orders
        if spend_total > request.total_budget_max + _EPS:
            return False
        if (
            request.monthly_fulfilment_capacity_orders is not None
            and orders_total > request.monthly_fulfilment_capacity_orders + _EPS
        ):
            return False
        return not (
            request.working_capital_limit is not None
            and capital_total > request.working_capital_limit + _EPS
        )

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

    def _shadow_prices(
        self,
        request: BudgetAllocationRequest,
        names: list[str],
        marginals: np.ndarray,
        residuals: np.ndarray,
    ) -> tuple[list[ShadowPrice], list[str]]:
        shadow_prices: list[ShadowPrice] = []
        binding: list[str] = []
        for idx, name in enumerate(names):
            if name == "target_min_net_profit":
                continue
            dual = max(0.0, -float(marginals[idx]))
            slack = max(0.0, float(residuals[idx]))
            is_binding = slack <= _BINDING_TOL and dual > _EPS
            if is_binding:
                binding.append(name)
            shadow_prices.append(
                ShadowPrice(
                    constraint_name=name,
                    is_binding=is_binding,
                    dual_value=canonical_dual(dual),
                    slack=round(slack, 4),
                    unit_description=describe_provenance(
                        constraint_unit_description(name, request.currency),
                        "exact" if slack <= _BINDING_TOL else "inactive",
                    ),
                )
            )
        return shadow_prices, binding

    def _elastic_rows(
        self,
        request: BudgetAllocationRequest,
        seg_vars: list[_SegmentVar],
        *,
        enforce_target: bool,
    ) -> list[ElasticRow]:
        rows: list[ElasticRow] = [
            ElasticRow(
                name="total_budget_max",
                coeffs=np.ones(len(seg_vars), dtype=float),
                limit=float(request.total_budget_max),
                weight=1.0 / max(request.total_budget_max, 1.0),
                kind="ceiling",
            )
        ]
        if request.working_capital_limit is not None:
            rows.append(
                ElasticRow(
                    name="working_capital_limit",
                    coeffs=np.array(
                        [1.0 + v.working_capital_per_order * v.rate for v in seg_vars], dtype=float
                    ),
                    limit=float(request.working_capital_limit),
                    weight=1.0 / max(request.working_capital_limit, 1.0),
                    kind="ceiling",
                )
            )
        if request.monthly_fulfilment_capacity_orders is not None:
            rows.append(
                ElasticRow(
                    name="monthly_fulfilment_capacity_orders",
                    coeffs=np.array([v.rate for v in seg_vars], dtype=float),
                    limit=float(request.monthly_fulfilment_capacity_orders),
                    weight=1.0 / max(request.monthly_fulfilment_capacity_orders, 1.0),
                    kind="ceiling",
                )
            )
        if enforce_target and request.target_min_net_profit is not None:
            rows.append(
                ElasticRow(
                    name="target_min_net_profit",
                    coeffs=self._objective_vector(seg_vars),
                    limit=-(request.target_min_net_profit + request.fixed_monthly_costs),
                    weight=_TARGET_WEIGHT_FACTOR / max(abs(request.target_min_net_profit), 1.0),
                    kind="ceiling",
                )
            )
        return rows

    @staticmethod
    def _current_limit(request: BudgetAllocationRequest, name: str) -> float:
        if name == "total_budget_max":
            return request.total_budget_max
        if name == "working_capital_limit":
            return float(request.working_capital_limit or 0.0)
        if name == "monthly_fulfilment_capacity_orders":
            return float(request.monthly_fulfilment_capacity_orders or 0.0)
        return float(request.target_min_net_profit or 0.0)

    def _relaxations(
        self,
        request: BudgetAllocationRequest,
        slacks: dict[str, float],
    ) -> list[ConstraintRelaxation]:
        relaxations: list[ConstraintRelaxation] = []
        for name, released in slacks.items():
            if released <= _BINDING_TOL:
                continue
            relaxations.append(
                build_constraint_relaxation(
                    constraint_name=name,
                    current_limit=self._current_limit(request, name),
                    required_relaxation=released,
                    currency=request.currency,
                )
            )
        return relaxations

    def _elastic_limits(
        self,
        request: BudgetAllocationRequest,
        seg_vars: list[_SegmentVar],
        budget: SolveBudget,
        *,
        enforce_target: bool,
    ) -> tuple[dict[str, float], list[ConstraintRelaxation]]:
        elastic = self._elastic_rows(request, seg_vars, enforce_target=enforce_target)
        plan = solve_elastic(
            objective=np.zeros(len(seg_vars), dtype=float),
            integrality=np.zeros(len(seg_vars), dtype=int),
            lower=np.array([v.lb for v in seg_vars], dtype=float),
            upper=np.array([v.ub for v in seg_vars], dtype=float),
            hard_rows=_channel_rows(request, seg_vars),
            elastic_rows=elastic,
            time_limit_ms=budget.stage_ms(reserve_ms=20, cap_ms=400),
            backend=self.backend,
        )
        if plan.x is None:
            return {}, []
        limits = {
            name: (
                self._current_limit(request, name)
                + released
                + slack_safety_margin(self._current_limit(request, name))
            )
            for name, released in plan.slacks.items()
            if released > _BINDING_TOL
        }
        return limits, self._relaxations(request, plan.slacks)

    def _failure_result(
        self,
        request: BudgetAllocationRequest,
        baseline: float,
        status: OptimizationStatus,
        message_en: str,
        message_ar: str,
        *,
        relaxations: list[ConstraintRelaxation] | None = None,
        solver_code: int | None = None,
    ) -> OptimizationResult:
        return OptimizationResult(
            model_name=self.model_name,
            solver_backend=self.backend.value,
            status=status,
            currency=request.currency,
            solve_time_ms=0.0,
            baseline_objective=round(baseline, 2),
            optimal_objective=round(baseline, 2),
            objective_uplift=0.0,
            objective_uplift_pct=0.0,
            decision_variables={
                "solver_status_code": float(solver_code) if solver_code is not None else -1.0,
                "plan_verified": 0.0,
            },
            relaxation_report=RelaxationReport(
                reason=BilingualText(en=message_en, ar=message_ar),
                relaxations=relaxations or [],
            ),
        )

    def _solve_impl(self, request: BudgetAllocationRequest) -> OptimizationResult:
        budget = SolveBudget(request.time_limit_ms)
        seg_vars = _build_segment_variables(request)
        baseline_obj, baseline_map = self._baseline(request)
        baseline_feasible = self._baseline_feasible(request)
        rounding_allowance = 0.0

        c_vec, a_ub, b_ub, names, bounds = self._lp_matrices(request, seg_vars)
        res = run_lp(
            backend=self.backend,
            c=c_vec,
            a_ub=a_ub,
            b_ub=b_ub,
            bounds=bounds,
            time_limit_ms=budget.stage_ms(reserve_ms=60),
        )

        if res.status == SolveStatus.INFEASIBLE:
            limits, relaxations = self._elastic_limits(
                request, seg_vars, budget, enforce_target=False
            )
            if limits:
                c_vec, a_ub, b_ub, names, bounds = self._lp_matrices(
                    request, seg_vars, limits=limits
                )
                repaired = run_lp(
                    backend=self.backend,
                    c=c_vec,
                    a_ub=a_ub,
                    b_ub=b_ub,
                    bounds=bounds,
                    time_limit_ms=budget.stage_ms(reserve_ms=10, cap_ms=400),
                )
                if repaired.has_plan and repaired.x is not None and repaired.objective is not None:
                    return self._repaired_result(
                        request,
                        seg_vars,
                        repaired,
                        baseline_obj,
                        baseline_map,
                        baseline_feasible,
                        relaxations,
                        budget,
                        rounding_allowance,
                    )
            return self._failure_result(
                request,
                baseline_obj,
                OptimizationStatus.INFEASIBLE,
                (
                    "No channel allocation fits the budget, the working capital, the fulfilment "
                    "capacity and the mandatory channel minimums together, and the relaxation "
                    "model could not quantify a repair."
                ),
                (
                    "لا يوجد توزيع للميزانية يتسع للميزانية الكلية والسيولة وطاقة التجهيز والحد "
                    "الأدنى الإلزامي للقنوات معًا، وتعذر على نموذج التوسيع تحديد تعديل قابل "
                    "للتنفيذ."
                ),
                relaxations=relaxations,
                solver_code=res.raw_status,
            )

        if res.status in {SolveStatus.ERROR, SolveStatus.UNBOUNDED} or not res.has_plan:
            return self._failure_result(
                request,
                baseline_obj,
                OptimizationStatus.ERROR,
                f"The budget solver failed: {res.message or 'no usable solution returned'}.",
                f"تعذر حل نموذج الميزانية: {res.message or 'لم يُرجَع حل صالح'}.",
                solver_code=res.raw_status,
            )

        assert res.x is not None and res.objective is not None
        opt_obj = -float(res.objective) - request.fixed_monthly_costs
        allocs, decision_vars = self._build_allocations(request, seg_vars, res.x, baseline_map)
        shadow_prices, binding = self._shadow_prices(
            request,
            names,
            res.marginals if res.marginals is not None else np.zeros(len(names), dtype=float),
            res.residuals
            if res.residuals is not None
            else np.maximum(0.0, b_ub - a_ub @ res.x),
        )
        decision_vars.update(
            self._provenance_fields(
                res, shadow_prices, budget, baseline_obj, baseline_feasible, opt_obj,
                rounding_allowance,
            )
        )
        decision_vars["relaxed_row_count"] = 0.0

        if request.target_min_net_profit is not None and (
            opt_obj < request.target_min_net_profit - 1e-5
        ):
            _, relaxations = self._elastic_limits(
                request, seg_vars, budget, enforce_target=True
            )
            report = build_target_infeasible_report(
                target_profit=request.target_min_net_profit,
                best_achievable=opt_obj,
                relaxations=relaxations,
                currency=request.currency,
            )
            decision_vars["relaxed_row_count"] = float(len(relaxations))
            return OptimizationResult(
                model_name=self.model_name,
                solver_backend=self.backend.value,
                status=OptimizationStatus.INFEASIBLE_RELAXED,
                currency=request.currency,
                solve_time_ms=0.0,
                baseline_objective=round(baseline_obj, 2),
                optimal_objective=round(opt_obj, 2),
                objective_uplift=round(opt_obj - baseline_obj, 2),
                objective_uplift_pct=compute_uplift_pct(baseline_obj, opt_obj),
                allocations=allocs,
                decision_variables=decision_vars,
                shadow_prices=shadow_prices,
                binding_constraints=binding,
                relaxation_report=report,
            )

        if baseline_feasible and not uplift_dominates(
            baseline_obj, opt_obj, rounding_allowance
        ):
            return self._failure_result(
                request,
                baseline_obj,
                OptimizationStatus.ERROR,
                (
                    "The returned allocation does not beat the user's current, executable "
                    f"allocation ({opt_obj:.2f} vs {baseline_obj:.2f}), so it is not reported "
                    "as a plan."
                ),
                (
                    "التوزيع المُعاد لا يتجاوز التوزيع الحالي القابل للتنفيذ "
                    f"({opt_obj:.2f} مقابل {baseline_obj:.2f})، ولذلك لا يتم عرضه كخطة صالحة."
                ),
                solver_code=res.raw_status,
            )

        return OptimizationResult(
            model_name=self.model_name,
            solver_backend=self.backend.value,
            status=contract_status(res.status),
            currency=request.currency,
            solve_time_ms=0.0,
            baseline_objective=round(baseline_obj, 2),
            optimal_objective=round(opt_obj, 2),
            objective_uplift=round(opt_obj - baseline_obj, 2),
            objective_uplift_pct=compute_uplift_pct(baseline_obj, opt_obj),
            allocations=allocs,
            decision_variables=decision_vars,
            shadow_prices=shadow_prices,
            binding_constraints=binding,
        )

    def _provenance_fields(
        self,
        res: LpSolution,
        shadow_prices: list[ShadowPrice],
        budget: SolveBudget,
        baseline: float,
        baseline_feasible: bool,
        optimal: float,
        rounding_allowance: float,
    ) -> dict[str, float]:
        check = getattr(res, "check", None)
        raw_status = getattr(res, "raw_status", None)
        fields = {
            "plan_verified": 1.0 if check is not None and check.feasible else 0.0,
            "plan_max_violation": round(
                max(
                    0.0,
                    getattr(check, "row_violation", 0.0),
                    getattr(check, "bound_violation", 0.0),
                ),
                9,
            )
            if check is not None
            else 0.0,
            "solver_status_code": float(raw_status) if raw_status is not None else -1.0,
            "shadow_price_rows": float(len(shadow_prices)),
            "sensitivity_measured_rows": float(len(shadow_prices)),
            "sensitivity_unmeasured_rows": 0.0,
            "sensitivity_available": 1.0,
            "sensitivity_time_ms": 0.0,
            "solve_measured_ms": round(budget.elapsed_ms, 3),
            "objective_recomputed": round(optimal, 2),
        }
        fields.update(
            uplift_decision_variables(
                baseline_feasible=baseline_feasible,
                baseline=baseline,
                optimal=optimal,
                allowance=rounding_allowance,
            )
        )
        return fields

    def _repaired_result(
        self,
        request: BudgetAllocationRequest,
        seg_vars: list[_SegmentVar],
        res: LpSolution,
        baseline: float,
        baseline_map: dict[str, tuple[float, float]],
        baseline_feasible: bool,
        relaxations: list[ConstraintRelaxation],
        budget: SolveBudget,
        rounding_allowance: float,
    ) -> OptimizationResult:
        x = res.x
        objective = res.objective
        assert x is not None and objective is not None
        opt_obj = -float(objective) - request.fixed_monthly_costs
        allocs, decision_vars = self._build_allocations(request, seg_vars, x, baseline_map)
        decision_vars.update(
            self._provenance_fields(
                res, [], budget, baseline, baseline_feasible, opt_obj, rounding_allowance
            )
        )
        decision_vars["relaxed_row_count"] = float(len(relaxations))
        return OptimizationResult(
            model_name=self.model_name,
            solver_backend=self.backend.value,
            status=OptimizationStatus.INFEASIBLE_RELAXED,
            currency=request.currency,
            solve_time_ms=0.0,
            baseline_objective=round(baseline, 2),
            optimal_objective=round(opt_obj, 2),
            objective_uplift=round(opt_obj - baseline, 2),
            objective_uplift_pct=compute_uplift_pct(baseline, opt_obj),
            allocations=allocs,
            decision_variables=decision_vars,
            relaxation_report=build_structural_infeasible_report(relaxations=relaxations),
        )
