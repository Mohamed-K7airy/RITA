from __future__ import annotations

import numpy as np

from core.contracts.common import BilingualText
from core.contracts.optimization import (
    ChannelAllocation,
    ConstraintRelaxation,
    OptimizationModelName,
    OptimizationResult,
    OptimizationStatus,
    RelaxationReport,
    SalesCapacityRequest,
    SalesTaskSegment,
    ShadowPrice,
)
from core.optimization.base import BaseOptimizationSolver, ProblemFamily
from core.optimization.infeasibility import (
    build_constraint_relaxation,
    build_floor_relaxation,
    constraint_unit_description,
)
from core.optimization.models._shared import (
    ElasticRow,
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
_HOUR_DECIMALS = 4
_FLOOR_WEIGHT_FACTOR = 1.001


def _task_rows(tasks: list[SalesTaskSegment]) -> tuple[list[str], list[str]]:
    return (
        [f"task_max:{task.task_id}" for task in tasks],
        [f"task_min:{task.task_id}" for task in tasks],
    )


def _build_lp(
    tasks: list[SalesTaskSegment],
    *,
    total_hours: float,
    min_hours: list[float],
    max_hours: list[float],
) -> tuple[np.ndarray, np.ndarray, np.ndarray, list[str], list[tuple[float, float | None]]]:
    n = len(tasks)
    c = np.array([-task.expected_realized_margin_per_hour for task in tasks], dtype=float)
    bounds: list[tuple[float, float | None]] = [(0.0, None) for _ in range(n)]
    max_names, min_names = _task_rows(tasks)

    rows: list[np.ndarray] = []
    limits: list[float] = []
    names: list[str] = []

    rows.append(np.ones(n, dtype=float))
    limits.append(float(total_hours))
    names.append("total_weekly_hours")

    for k in range(n):
        row = np.zeros(n, dtype=float)
        row[k] = 1.0
        rows.append(row)
        limits.append(float(max_hours[k]))
        names.append(max_names[k])

    for k in range(n):
        row = np.zeros(n, dtype=float)
        row[k] = -1.0
        rows.append(row)
        limits.append(-float(min_hours[k]))
        names.append(min_names[k])

    return c, np.vstack(rows), np.array(limits, dtype=float), names, bounds


class SalesCapacitySolver(BaseOptimizationSolver[SalesCapacityRequest]):
    """Model #4: distribute limited weekly team hours across task segments."""

    model_name = OptimizationModelName.SALES_CAPACITY
    request_type = SalesCapacityRequest
    problem_family = ProblemFamily.LP

    @staticmethod
    def _baseline_margin(tasks: list[SalesTaskSegment]) -> float:
        return sum(
            task.expected_realized_margin_per_hour * task.current_weekly_hours for task in tasks
        )

    @staticmethod
    def _baseline_is_feasible(request: SalesCapacityRequest) -> bool:
        current_total = sum(task.current_weekly_hours for task in request.tasks)
        if current_total > request.total_weekly_hours + 1e-6:
            return False
        return all(
            task.min_weekly_hours - 1e-6
            <= task.current_weekly_hours
            <= task.max_weekly_hours + 1e-6
            for task in request.tasks
        )

    @staticmethod
    def _verify_hours(
        hours: list[float],
        *,
        total_hours: float,
        min_hours: list[float],
        max_hours: list[float],
    ) -> tuple[bool, float]:
        violation = max(0.0, sum(hours) - total_hours)
        for hour, lower, upper in zip(hours, min_hours, max_hours, strict=True):
            violation = max(violation, max(0.0, lower - hour), max(0.0, hour - upper))
        return violation <= _BINDING_TOL, violation

    def _build_allocations(
        self,
        request: SalesCapacityRequest,
        hours: list[float],
    ) -> tuple[list[ChannelAllocation], dict[str, float], float]:
        allocations: list[ChannelAllocation] = []
        decision_vars: dict[str, float] = {}
        total_margin = 0.0
        for task, opt_hours in zip(request.tasks, hours, strict=True):
            rate = task.expected_realized_margin_per_hour
            base_margin = rate * task.current_weekly_hours
            opt_margin = rate * opt_hours
            total_margin += opt_margin
            allocations.append(
                ChannelAllocation(
                    channel_id=task.task_id,
                    current_spend=round(base_margin, 2),
                    optimal_spend=round(opt_margin, 2),
                    delta_spend=round(opt_margin - base_margin, 2),
                    expected_orders_current=round(task.current_weekly_hours, _HOUR_DECIMALS),
                    expected_orders_optimal=round(opt_hours, _HOUR_DECIMALS),
                    expected_profit_contribution_current=round(base_margin, 2),
                    expected_profit_contribution_optimal=round(opt_margin, 2),
                )
            )
            decision_vars[f"hours:{task.task_id}"] = round(opt_hours, _HOUR_DECIMALS)
            decision_vars[f"margin_per_hour:{task.task_id}"] = round(rate, 4)
            decision_vars[f"realized_margin:{task.task_id}"] = round(opt_margin, 2)
        return allocations, decision_vars, total_margin

    def _shadow_prices(
        self,
        request: SalesCapacityRequest,
        names: list[str],
        marginals: np.ndarray,
        residuals: np.ndarray,
    ) -> tuple[list[ShadowPrice], list[str]]:
        shadow_prices: list[ShadowPrice] = []
        binding: list[str] = []
        for idx, name in enumerate(names):
            dual = -float(marginals[idx])
            slack = max(0.0, float(residuals[idx]))
            is_binding = slack <= _BINDING_TOL and dual > _EPS
            if is_binding:
                binding.append(name)
            provenance = "exact" if slack <= _BINDING_TOL else "inactive"
            shadow_prices.append(
                ShadowPrice(
                    constraint_name=name,
                    is_binding=is_binding,
                    dual_value=canonical_dual(dual),
                    slack=round(slack, 4),
                    unit_description=describe_provenance(
                        constraint_unit_description(name, request.currency), provenance
                    ),
                )
            )
        return shadow_prices, binding

    def _elastic_relaxation(
        self, request: SalesCapacityRequest, budget: SolveBudget
    ) -> tuple[list[ConstraintRelaxation], float, list[float]] | None:
        tasks = request.tasks
        n = len(tasks)
        min_hours = [task.min_weekly_hours for task in tasks]
        max_hours = [task.max_weekly_hours for task in tasks]

        elastic: list[ElasticRow] = [
            ElasticRow(
                name="total_weekly_hours",
                coeffs=np.ones(n, dtype=float),
                limit=float(request.total_weekly_hours),
                weight=1.0 / max(request.total_weekly_hours, 1.0),
                kind="ceiling",
            )
        ]
        for k, task in enumerate(tasks):
            if task.min_weekly_hours <= 0.0:
                continue
            row = np.zeros(n, dtype=float)
            row[k] = -1.0
            elastic.append(
                ElasticRow(
                    name=f"task_min:{task.task_id}",
                    coeffs=row,
                    limit=-float(task.min_weekly_hours),
                    weight=_FLOOR_WEIGHT_FACTOR / max(task.min_weekly_hours, 1.0),
                    kind="floor",
                )
            )

        hard = []
        for k, task in enumerate(tasks):
            row = np.zeros(n, dtype=float)
            row[k] = 1.0
            hard.append((f"task_max:{task.task_id}", row, float(task.max_weekly_hours)))

        plan = solve_elastic(
            objective=np.zeros(n, dtype=float),
            integrality=np.zeros(n, dtype=int),
            lower=np.zeros(n, dtype=float),
            upper=np.array(max_hours, dtype=float),
            hard_rows=hard,
            elastic_rows=elastic,
            time_limit_ms=budget.stage_ms(reserve_ms=20, cap_ms=400),
            backend=self.backend,
        )
        if plan.x is None:
            return None

        relaxations: list[ConstraintRelaxation] = []
        extra_hours = plan.slacks.get("total_weekly_hours", 0.0)
        if extra_hours > _BINDING_TOL:
            relaxations.append(
                build_constraint_relaxation(
                    constraint_name="total_weekly_hours",
                    current_limit=request.total_weekly_hours,
                    required_relaxation=extra_hours,
                    currency=request.currency,
                )
            )
        relaxed_min = list(min_hours)
        for row in elastic:
            if row.kind != "floor":
                continue
            released = plan.slacks.get(row.name, 0.0)
            if released <= _BINDING_TOL:
                continue
            task_id = row.name.split(":", 1)[1]
            index = next(k for k, task in enumerate(tasks) if task.task_id == task_id)
            relaxed_min[index] = max(
                0.0, min_hours[index] - released - slack_safety_margin(min_hours[index])
            )
            relaxations.append(
                build_floor_relaxation(
                    constraint_name=row.name,
                    current_floor=min_hours[index],
                    required_reduction=released,
                    currency=request.currency,
                    kind="hours",
                )
            )
        if not relaxations:
            return None
        relaxed_capacity = (
            request.total_weekly_hours
            + extra_hours
            + slack_safety_margin(request.total_weekly_hours)
        )
        return relaxations, relaxed_capacity, relaxed_min

    def _failure_result(
        self,
        request: SalesCapacityRequest,
        baseline_margin: float,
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
            baseline_objective=round(baseline_margin, 2),
            optimal_objective=round(baseline_margin, 2),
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

    def _solve_impl(self, request: SalesCapacityRequest) -> OptimizationResult:
        tasks = request.tasks
        budget = SolveBudget(request.time_limit_ms)
        baseline_margin = self._baseline_margin(tasks)
        baseline_feasible = self._baseline_is_feasible(request)

        min_hours = [task.min_weekly_hours for task in tasks]
        max_hours = [task.max_weekly_hours for task in tasks]
        total_hours = request.total_weekly_hours

        c, a_ub, b_ub, names, bounds = _build_lp(
            tasks, total_hours=total_hours, min_hours=min_hours, max_hours=max_hours
        )
        res = run_lp(
            backend=self.backend,
            c=c,
            a_ub=a_ub,
            b_ub=b_ub,
            bounds=bounds,
            time_limit_ms=budget.stage_ms(reserve_ms=60),
        )

        relaxations: list[ConstraintRelaxation] = []
        if res.status == SolveStatus.INFEASIBLE:
            relaxed = self._elastic_relaxation(request, budget)
            if relaxed is None:
                return self._failure_result(
                    request,
                    baseline_margin,
                    OptimizationStatus.INFEASIBLE,
                    (
                        "No weekly hours allocation satisfies the task minimums, and the "
                        "relaxation model could not quantify a repair."
                    ),
                    (
                        "لا يوجد توزيع لساعات العمل الأسبوعية يحقق الحد الأدنى للمهام، وتعذر "
                        "على نموذج التوسيع تحديد تعديل قابل للتنفيذ."
                    ),
                    solver_code=res.raw_status,
                )
            relaxations, total_hours, min_hours = relaxed
            c, a_ub, b_ub, names, bounds = _build_lp(
                tasks, total_hours=total_hours, min_hours=min_hours, max_hours=max_hours
            )
            res = run_lp(
                backend=self.backend,
                c=c,
                a_ub=a_ub,
                b_ub=b_ub,
                bounds=bounds,
                time_limit_ms=budget.stage_ms(reserve_ms=10, cap_ms=400),
            )

        if res.status in {SolveStatus.UNBOUNDED}:
            return self._failure_result(
                request,
                baseline_margin,
                OptimizationStatus.ERROR,
                (
                    "The hours model is unbounded: a task has no finite ceiling, so no finite "
                    "plan can be optimal."
                ),
                (
                    "نموذج الساعات غير محدود: إحدى المهام بلا سقف نهائي، فلا توجد خطة محدودة "
                    "تكون مثالية."
                ),
                solver_code=res.raw_status,
            )
        if res.status == SolveStatus.ERROR or not res.has_plan or res.x is None:
            return self._failure_result(
                request,
                baseline_margin,
                OptimizationStatus.ERROR,
                f"The hours solver failed: {res.message or 'no usable solution returned'}.",
                f"تعذر حل نموذج الساعات: {res.message or 'لم يُرجَع حل صالح'}.",
                solver_code=res.raw_status,
            )
        if res.status == SolveStatus.INFEASIBLE:
            return self._failure_result(
                request,
                baseline_margin,
                OptimizationStatus.INFEASIBLE,
                "The relaxed hours allocation is still infeasible for these inputs.",
                "توزيع الساعات بعد التوسيع ما زال غير ممكن لهذه المدخلات.",
                relaxations=relaxations,
                solver_code=res.raw_status,
            )

        hours = [max(0.0, float(res.x[k])) for k in range(len(tasks))]
        verified, violation = self._verify_hours(
            hours, total_hours=total_hours, min_hours=min_hours, max_hours=max_hours
        )
        allocations, decision_vars, optimal_margin = self._build_allocations(request, hours)
        decision_vars["hours_total"] = round(sum(hours), _HOUR_DECIMALS)
        decision_vars["hours_capacity"] = round(total_hours, _HOUR_DECIMALS)
        decision_vars["unused_hours"] = round(max(0.0, total_hours - sum(hours)), _HOUR_DECIMALS)
        decision_vars["baseline_hours_total"] = round(
            sum(task.current_weekly_hours for task in tasks), _HOUR_DECIMALS
        )
        rounding_allowance = 10.0 ** (-_HOUR_DECIMALS) * sum(
            task.expected_realized_margin_per_hour for task in tasks
        )
        decision_vars.update(
            uplift_decision_variables(
                baseline_feasible=baseline_feasible,
                baseline=baseline_margin,
                optimal=optimal_margin,
                allowance=rounding_allowance,
            )
        )
        decision_vars["plan_verified"] = 1.0 if verified else 0.0
        decision_vars["plan_max_violation"] = round(violation, 9)
        decision_vars["relaxed_row_count"] = float(len(relaxations))
        decision_vars["solver_status_code"] = (
            float(res.raw_status) if res.raw_status is not None else -1.0
        )
        decision_vars["objective_recomputed"] = round(optimal_margin, 2)

        marginals = res.marginals
        residuals = res.residuals
        if marginals is None or residuals is None:  # pragma: no cover
            shadow_prices, binding = [], []
        else:
            shadow_prices, binding = self._shadow_prices(request, names, marginals, residuals)
        decision_vars["shadow_price_rows"] = float(len(shadow_prices))
        decision_vars["sensitivity_measured_rows"] = float(len(shadow_prices))
        decision_vars["sensitivity_unmeasured_rows"] = 0.0
        decision_vars["sensitivity_available"] = 1.0
        decision_vars["sensitivity_time_ms"] = 0.0
        decision_vars["solve_measured_ms"] = round(budget.elapsed_ms, 3)

        if not verified:
            return self._failure_result(
                request,
                baseline_margin,
                OptimizationStatus.ERROR,
                (
                    "The returned hours plan failed independent re-validation "
                    f"(worst violation {violation:.6f} hours), so it is not reported as a plan."
                ),
                (
                    "فشلت إعادة التحقق المستقلة من خطة الساعات "
                    f"(أقصى تجاوز {violation:.6f} ساعة)، ولذلك لا يتم عرضها كخطة صالحة."
                ),
                relaxations=relaxations,
                solver_code=res.raw_status,
            )

        if baseline_feasible and not uplift_dominates(
            baseline_margin, optimal_margin, rounding_allowance
        ):
            return self._failure_result(
                request,
                baseline_margin,
                OptimizationStatus.ERROR,
                (
                    "The returned hours plan does not dominate the current roster that already "
                    f"respects capacity ({optimal_margin:.2f} vs {baseline_margin:.2f}), so it "
                    "is not reported as a plan."
                ),
                (
                    "خطة الساعات المُعادة لا تتجاوز الجدول الحالي القابل للتنفيذ "
                    f"({optimal_margin:.2f} مقابل {baseline_margin:.2f})، ولذلك لا يتم عرضها "
                    "كخطة صالحة."
                ),
                relaxations=relaxations,
                solver_code=res.raw_status,
            )

        status = (
            OptimizationStatus.INFEASIBLE_RELAXED
            if relaxations
            else contract_status(res.status)
        )

        return OptimizationResult(
            model_name=self.model_name,
            solver_backend=self.backend.value,
            status=status,
            currency=request.currency,
            solve_time_ms=0.0,
            baseline_objective=round(baseline_margin, 2),
            optimal_objective=round(optimal_margin, 2),
            objective_uplift=round(optimal_margin - baseline_margin, 2),
            objective_uplift_pct=compute_uplift_pct(baseline_margin, optimal_margin),
            allocations=allocations,
            decision_variables=decision_vars,
            shadow_prices=shadow_prices,
            binding_constraints=binding,
            relaxation_report=(
                RelaxationReport(
                    reason=BilingualText(
                        en=(
                            "The committed minimum hours do not fit inside the weekly team "
                            "capacity, so no roster satisfies every task. Below are the minimum "
                            "adjustments needed; the plan shown uses those relaxed limits."
                        ),
                        ar=(
                            "الحد الأدنى الملتزم به من الساعات لا يتسع في طاقة الفريق الأسبوعية، "
                            "فلا توجد خطة توزيع تحقق كل المهام. فيما يلي أقل تعديلات مطلوبة، "
                            "والخطة المعروضة مبنية على هذه الحدود الموسّعة."
                        ),
                    ),
                    relaxations=relaxations,
                )
                if relaxations
                else None
            ),
        )
