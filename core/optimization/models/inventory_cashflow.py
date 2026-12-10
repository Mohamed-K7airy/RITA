from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from core.contracts.common import BilingualText
from core.contracts.optimization import (
    ChannelAllocation,
    ConstraintRelaxation,
    InventoryCashflowRequest,
    InventorySKUSpec,
    OptimizationModelName,
    OptimizationResult,
    OptimizationStatus,
    RelaxationReport,
    ShadowPrice,
)
from core.optimization.base import BaseOptimizationSolver
from core.optimization.infeasibility import (
    build_constraint_relaxation,
    build_floor_relaxation,
    constraint_unit_description,
)
from core.optimization.models._shared import (
    ElasticRow,
    MilpSpec,
    SensitivityTracker,
    SolveBudget,
    SolveStatus,
    canonical_dual,
    compute_uplift_pct,
    contract_status,
    describe_provenance,
    slack_safety_margin,
    solve_elastic,
    solve_milp,
    uplift_decision_variables,
    uplift_dominates,
)

_EPS = 1e-6
_BINDING_TOL = 1e-4
_FLOOR_WEIGHT_FACTOR = 1.001


@dataclass(frozen=True)
class _SkuPlan:
    sku_id: str
    order_qty: int
    units_sold: float
    stockout_units: float
    leftover_units: float
    cash_used: float
    gross_profit: float
    stockout_penalty: float
    holding_cost: float
    net_profit: float


def _evaluate_sku(sku: InventorySKUSpec, order_qty: int) -> _SkuPlan:
    qty = max(0, int(order_qty))
    supply = sku.current_stock + qty
    sold = min(sku.expected_demand, float(supply))
    stockout = max(0.0, sku.expected_demand - sold)
    leftover = max(0.0, float(supply) - sold)
    gross_profit = sku.unit_contribution_margin * sold
    stockout_penalty = sku.stockout_penalty_per_unit * stockout
    holding_cost = sku.holding_cost_per_unit * leftover
    return _SkuPlan(
        sku_id=sku.sku_id,
        order_qty=qty,
        units_sold=sold,
        stockout_units=stockout,
        leftover_units=leftover,
        cash_used=sku.unit_purchase_cost * qty,
        gross_profit=gross_profit,
        stockout_penalty=stockout_penalty,
        holding_cost=holding_cost,
        net_profit=gross_profit - stockout_penalty - holding_cost,
    )


def _build_spec(
    request: InventoryCashflowRequest,
    *,
    effective_moq: list[int],
    cash_limit: float,
    storage_rhs: float | None,
) -> MilpSpec:
    skus = request.skus
    n = len(skus)
    size = 3 * n

    c = np.zeros(size, dtype=float)
    for i, sku in enumerate(skus):
        c[i] = sku.holding_cost_per_unit
        c[2 * n + i] = -(sku.unit_contribution_margin + sku.holding_cost_per_unit
                         + sku.stockout_penalty_per_unit)

    integrality = np.zeros(size, dtype=int)
    integrality[:n] = 1
    integrality[n : 2 * n] = 1

    lower = np.zeros(size, dtype=float)
    upper = np.zeros(size, dtype=float)
    for i, sku in enumerate(skus):
        upper[i] = float(sku.max_order_qty)
        upper[n + i] = 1.0
        upper[2 * n + i] = float(sku.expected_demand)

    rows: list[np.ndarray] = []
    limits: list[float] = []
    names: list[str] = []

    cash_row = np.zeros(size, dtype=float)
    for i, sku in enumerate(skus):
        cash_row[i] = sku.unit_purchase_cost
    rows.append(cash_row)
    limits.append(float(cash_limit))
    names.append("working_capital_limit")

    if storage_rhs is not None:
        storage_row = np.zeros(size, dtype=float)
        for i, sku in enumerate(skus):
            storage_row[i] = sku.storage_units_per_item
        rows.append(storage_row)
        limits.append(float(storage_rhs))
        names.append("storage_capacity_units")

    for i, sku in enumerate(skus):
        row = np.zeros(size, dtype=float)
        row[i] = 1.0
        row[n + i] = -float(sku.max_order_qty)
        rows.append(row)
        limits.append(0.0)
        names.append(f"max_order_qty:{sku.sku_id}")

        moq = effective_moq[i]
        if moq > 0:
            row = np.zeros(size, dtype=float)
            row[n + i] = float(moq)
            row[i] = -1.0
            rows.append(row)
            limits.append(0.0)
            names.append(f"supplier_moq:{sku.sku_id}")

        row = np.zeros(size, dtype=float)
        row[2 * n + i] = 1.0
        row[i] = -1.0
        rows.append(row)
        limits.append(float(sku.current_stock))
        names.append(f"sales_availability:{sku.sku_id}")

    return MilpSpec(
        c=c,
        integrality=integrality,
        lower=lower,
        upper=upper,
        a_ub=np.vstack(rows) if rows else np.zeros((0, size), dtype=float),
        b_ub=np.array(limits, dtype=float),
        row_names=tuple(names),
    )


class InventoryCashflowSolver(BaseOptimizationSolver[InventoryCashflowRequest]):
    """Model #3: reorder quantities per SKU under cash, MOQ and storage limits."""

    model_name = OptimizationModelName.INVENTORY_CASHFLOW
    request_type = InventoryCashflowRequest

    @staticmethod
    def _order_quantities(
        request: InventoryCashflowRequest, x: np.ndarray, effective_moq: list[int]
    ) -> list[int]:
        quantities: list[int] = []
        for i, sku in enumerate(request.skus):
            raw = float(x[i])
            qty = min(max(int(round(raw)), 0), int(sku.max_order_qty))
            needed = int(np.ceil(sku.expected_demand - sku.current_stock - 1e-9))
            useful = 0 if needed <= 0 else max(needed, effective_moq[i])
            quantities.append(min(qty, useful))
        return quantities

    @staticmethod
    def _baseline_quantities(request: InventoryCashflowRequest) -> list[int]:
        return [
            min(max(int(sku.baseline_order_qty), 0), int(sku.max_order_qty))
            for sku in request.skus
        ]

    @staticmethod
    def _plan_totals(
        request: InventoryCashflowRequest, quantities: list[int]
    ) -> tuple[list[_SkuPlan], float]:
        plans = [
            _evaluate_sku(sku, qty) for sku, qty in zip(request.skus, quantities, strict=True)
        ]
        return plans, sum(plan.net_profit for plan in plans)

    @staticmethod
    def _verify_plan(
        request: InventoryCashflowRequest,
        quantities: list[int],
        *,
        cash_limit: float,
        storage_limit: float | None,
        effective_moq: list[int],
    ) -> tuple[bool, float]:
        violation = 0.0
        cash = 0.0
        storage = 0.0
        for sku, qty, moq in zip(request.skus, quantities, effective_moq, strict=True):
            if not float(qty).is_integer() or qty < 0:
                violation = max(violation, 1.0)
            violation = max(violation, float(qty) - float(sku.max_order_qty))
            if qty > 0 and moq > 0:
                violation = max(violation, float(moq - qty))
            cash += sku.unit_purchase_cost * qty
            storage += sku.storage_units_per_item * (sku.current_stock + qty)
        violation = max(violation, cash - cash_limit)
        if storage_limit is not None:
            violation = max(violation, storage - storage_limit)
        return violation <= _BINDING_TOL, violation

    def _build_allocations(
        self,
        request: InventoryCashflowRequest,
        baseline_qty: list[int],
        optimal_qty: list[int],
    ) -> tuple[list[ChannelAllocation], dict[str, float], float]:
        baseline_plans, _ = self._plan_totals(request, baseline_qty)
        optimal_plans, optimal_profit = self._plan_totals(request, optimal_qty)

        allocations: list[ChannelAllocation] = []
        decision_vars: dict[str, float] = {}
        for base, opt in zip(baseline_plans, optimal_plans, strict=True):
            allocations.append(
                ChannelAllocation(
                    channel_id=opt.sku_id,
                    current_spend=round(base.cash_used, 2),
                    optimal_spend=round(opt.cash_used, 2),
                    delta_spend=round(opt.cash_used - base.cash_used, 2),
                    expected_orders_current=round(base.units_sold, 4),
                    expected_orders_optimal=round(opt.units_sold, 4),
                    expected_profit_contribution_current=round(base.net_profit, 2),
                    expected_profit_contribution_optimal=round(opt.net_profit, 2),
                )
            )
            decision_vars[f"order_qty:{opt.sku_id}"] = float(opt.order_qty)
            decision_vars[f"units_sold:{opt.sku_id}"] = round(opt.units_sold, 4)
            decision_vars[f"stockout_units:{opt.sku_id}"] = round(opt.stockout_units, 4)
            decision_vars[f"leftover_units:{opt.sku_id}"] = round(opt.leftover_units, 4)
            decision_vars[f"cash_used:{opt.sku_id}"] = round(opt.cash_used, 2)

        cash_used = sum(plan.cash_used for plan in optimal_plans)
        decision_vars["cash_used_total"] = round(cash_used, 2)
        decision_vars["cash_utilisation_pct"] = round(
            100.0 * cash_used / max(request.working_capital_limit, _EPS), 2
        )
        decision_vars["units_sold_total"] = round(
            sum(plan.units_sold for plan in optimal_plans), 4
        )
        return allocations, decision_vars, optimal_profit

    def _shadow_prices(
        self,
        request: InventoryCashflowRequest,
        spec: MilpSpec,
        *,
        milp_objective: float,
        cash_used: float,
        storage_used_for_orders: float | None,
        tracker: SensitivityTracker,
    ) -> tuple[list[ShadowPrice], list[str]]:
        shadow_prices: list[ShadowPrice] = []
        binding: list[str] = []
        base_profit = -float(milp_objective)

        def _profit_at(perturbed: MilpSpec) -> float | None:
            sol = solve_milp(perturbed, tracker.slice_ms(), self.backend)
            if not sol.has_plan or sol.objective is None:
                return None
            return -float(sol.objective)

        candidates: list[tuple[str, float, float, float]] = []
        cash_row_limit = float(spec.b_ub[spec.row_index("working_capital_limit")])
        candidates.append(
            (
                "working_capital_limit",
                cash_row_limit - cash_used,
                cash_row_limit,
                max(1.0, 0.01 * cash_row_limit),
            )
        )
        if storage_used_for_orders is not None and "storage_capacity_units" in spec.row_names:
            storage_row_limit = float(spec.b_ub[spec.row_index("storage_capacity_units")])
            candidates.append(
                (
                    "storage_capacity_units",
                    storage_row_limit - storage_used_for_orders,
                    storage_row_limit,
                    max(1.0, 0.01 * storage_row_limit),
                )
            )

        for name, slack, limit, delta in candidates:
            if slack > _BINDING_TOL:
                shadow_prices.append(
                    ShadowPrice(
                        constraint_name=name,
                        is_binding=False,
                        dual_value=0.0,
                        slack=round(max(0.0, slack), 4),
                        unit_description=describe_provenance(
                            constraint_unit_description(name, request.currency), "inactive"
                        ),
                    )
                )
                continue
            dual = tracker.probe(
                base_objective=base_profit,
                solve_at=lambda step, _row=name, _limit=limit: _profit_at(
                    spec.with_row_limit(_row, _limit + step)
                ),
                delta=delta,
            )
            if dual is None:
                continue
            is_binding = dual > _EPS
            if is_binding:
                binding.append(name)
            shadow_prices.append(
                ShadowPrice(
                    constraint_name=name,
                    is_binding=is_binding,
                    dual_value=canonical_dual(dual),
                    slack=round(max(0.0, slack), 4),
                    unit_description=describe_provenance(
                        constraint_unit_description(name, request.currency), "estimated"
                    ),
                )
            )
        return shadow_prices, binding

    @staticmethod
    def _moq_relaxations(
        request: InventoryCashflowRequest,
    ) -> tuple[list[ConstraintRelaxation], list[int]]:
        relaxations: list[ConstraintRelaxation] = []
        effective_moq: list[int] = []
        for sku in request.skus:
            if sku.supplier_moq > sku.max_order_qty:
                relaxations.append(
                    build_floor_relaxation(
                        constraint_name=f"supplier_moq:{sku.sku_id}",
                        current_floor=float(sku.supplier_moq),
                        required_reduction=float(sku.supplier_moq - sku.max_order_qty),
                        currency=request.currency,
                        kind="units",
                    )
                )
                effective_moq.append(int(sku.max_order_qty))
            else:
                effective_moq.append(int(sku.supplier_moq))
        return relaxations, effective_moq

    def _elastic_relaxation(
        self,
        request: InventoryCashflowRequest,
        *,
        cash_limit: float,
        storage_rhs: float | None,
        effective_moq: list[int],
        budget: SolveBudget,
    ) -> tuple[list[ConstraintRelaxation], float, float | None, list[int]] | None:
        skus = request.skus
        n = len(skus)
        size = 3 * n
        integrality = np.zeros(size, dtype=int)
        integrality[:n] = 1
        integrality[n : 2 * n] = 1
        lower = np.zeros(size, dtype=float)
        upper = np.zeros(size, dtype=float)
        for i, sku in enumerate(skus):
            upper[i] = float(sku.max_order_qty)
            upper[n + i] = 1.0
            upper[2 * n + i] = float(sku.expected_demand)

        hard: list[tuple[str, np.ndarray, float]] = []
        for i, sku in enumerate(skus):
            row = np.zeros(size, dtype=float)
            row[i] = 1.0
            row[n + i] = -float(sku.max_order_qty)
            hard.append((f"max_order_qty:{sku.sku_id}", row, 0.0))
            row = np.zeros(size, dtype=float)
            row[2 * n + i] = 1.0
            row[i] = -1.0
            hard.append((f"sales_availability:{sku.sku_id}", row, float(sku.current_stock)))

        elastic: list[ElasticRow] = []
        cash_row = np.zeros(size, dtype=float)
        for i, sku in enumerate(skus):
            cash_row[i] = sku.unit_purchase_cost
        elastic.append(
            ElasticRow(
                name="working_capital_limit",
                coeffs=cash_row,
                limit=float(cash_limit),
                weight=1.0 / max(1.0, abs(cash_limit)),
                kind="ceiling",
            )
        )
        if storage_rhs is not None:
            storage_row = np.zeros(size, dtype=float)
            for i, sku in enumerate(skus):
                storage_row[i] = sku.storage_units_per_item
            elastic.append(
                ElasticRow(
                    name="storage_capacity_units",
                    coeffs=storage_row,
                    limit=float(storage_rhs),
                    weight=1.0 / max(1.0, abs(storage_rhs)),
                    kind="ceiling",
                )
            )
        for i, sku in enumerate(skus):
            moq = effective_moq[i]
            if moq <= 0:
                continue
            row = np.zeros(size, dtype=float)
            row[n + i] = float(moq)
            row[i] = -1.0
            elastic.append(
                ElasticRow(
                    name=f"supplier_moq:{sku.sku_id}",
                    coeffs=row,
                    limit=0.0,
                    weight=_FLOOR_WEIGHT_FACTOR / max(1.0, float(moq)),
                    kind="floor",
                )
            )

        plan = solve_elastic(
            objective=np.zeros(size, dtype=float),
            integrality=integrality,
            lower=lower,
            upper=upper,
            hard_rows=hard,
            elastic_rows=elastic,
            time_limit_ms=budget.stage_ms(reserve_ms=20, cap_ms=400),
            backend=self.backend,
        )
        if plan.x is None:
            return None

        new_cash = float(cash_limit)
        new_storage = storage_rhs
        new_moq = list(effective_moq)
        relaxations: list[ConstraintRelaxation] = []
        for row in elastic:
            slack = plan.slacks.get(row.name, 0.0)
            if slack <= _BINDING_TOL:
                continue
            if row.name == "working_capital_limit":
                new_cash = float(cash_limit) + slack + slack_safety_margin(cash_limit)
                relaxations.append(
                    build_constraint_relaxation(
                        constraint_name=row.name,
                        current_limit=request.working_capital_limit,
                        required_relaxation=slack,
                        currency=request.currency,
                    )
                )
                continue
            if row.name == "storage_capacity_units":
                capacity = float(request.storage_capacity_units or 0.0)
                new_storage = (
                    float(storage_rhs or 0.0) + slack + slack_safety_margin(storage_rhs or 0.0)
                )
                relaxations.append(
                    build_constraint_relaxation(
                        constraint_name=row.name,
                        current_limit=capacity,
                        required_relaxation=slack,
                        currency=request.currency,
                    )
                )
                continue
            sku_id = row.name.split(":", 1)[1]
            index = next(i for i, sku in enumerate(skus) if sku.sku_id == sku_id)
            new_moq[index] = max(
                0,
                int(
                    np.floor(
                        effective_moq[index] - slack - slack_safety_margin(effective_moq[index])
                    )
                ),
            )
            relaxations.append(
                build_floor_relaxation(
                    constraint_name=row.name,
                    current_floor=float(skus[index].supplier_moq),
                    required_reduction=slack,
                    currency=request.currency,
                    kind="units",
                )
            )
        if not relaxations:
            return None
        return relaxations, new_cash, new_storage, new_moq

    def _failure_result(
        self,
        request: InventoryCashflowRequest,
        baseline_profit: float,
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
            baseline_objective=round(baseline_profit, 2),
            optimal_objective=round(baseline_profit, 2),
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

    def _solve_impl(self, request: InventoryCashflowRequest) -> OptimizationResult:
        budget = SolveBudget(request.time_limit_ms)
        baseline_qty = self._baseline_quantities(request)
        _, baseline_profit = self._plan_totals(request, baseline_qty)
        baseline_cash = sum(
            sku.unit_purchase_cost * qty
            for sku, qty in zip(request.skus, baseline_qty, strict=True)
        )

        relaxations, effective_moq = self._moq_relaxations(request)
        cash_limit = float(request.working_capital_limit)
        storage_capacity = request.storage_capacity_units
        on_hand = sum(sku.storage_units_per_item * sku.current_stock for sku in request.skus)
        storage_rhs: float | None = None
        if storage_capacity is not None:
            storage_rhs = float(storage_capacity) - on_hand
        storage_capacity_effective = storage_capacity

        spec = _build_spec(
            request,
            effective_moq=effective_moq,
            cash_limit=cash_limit,
            storage_rhs=storage_rhs,
        )
        solution = solve_milp(spec, budget.stage_ms(reserve_ms=60), self.backend)

        if solution.status == SolveStatus.INFEASIBLE:
            repaired = self._elastic_relaxation(
                request,
                cash_limit=cash_limit,
                storage_rhs=storage_rhs,
                effective_moq=effective_moq,
                budget=budget,
            )
            if repaired is None:
                return self._failure_result(
                    request,
                    baseline_profit,
                    OptimizationStatus.INFEASIBLE,
                    (
                        "No reorder plan fits the working capital, storage capacity and "
                        "supplier minimums together, and the relaxation model could not "
                        "quantify a repair."
                    ),
                    (
                        "لا توجد خطة إعادة طلب تتسع في السيولة ومساحة التخزين والحد الأدنى "
                        "للموردين معًا، وتعذر على نموذج التوسيع تحديد تعديل قابل للتنفيذ."
                    ),
                    relaxations=relaxations,
                    solver_code=solution.raw_status,
                )
            extra, cash_limit, storage_rhs, effective_moq = repaired
            relaxations.extend(extra)
            if storage_rhs is not None:
                storage_capacity_effective = storage_rhs + on_hand
            spec = _build_spec(
                request,
                effective_moq=effective_moq,
                cash_limit=cash_limit,
                storage_rhs=storage_rhs,
            )
            solution = solve_milp(spec, budget.stage_ms(reserve_ms=30, cap_ms=400), self.backend)

        if solution.status == SolveStatus.UNBOUNDED:
            return self._failure_result(
                request,
                baseline_profit,
                OptimizationStatus.ERROR,
                (
                    "The reorder model is unbounded: an SKU has no finite order ceiling, so no "
                    "finite plan can be optimal."
                ),
                (
                    "نموذج إعادة الطلب غير محدود: أحد الأصناف بلا سقف طلب نهائي، فلا توجد خطة "
                    "محدودة تكون مثالية."
                ),
                solver_code=solution.raw_status,
            )
        if solution.status == SolveStatus.ERROR or not solution.has_plan or solution.x is None:
            return self._failure_result(
                request,
                baseline_profit,
                OptimizationStatus.ERROR,
                (
                    "The reorder solver failed: "
                    f"{solution.message or 'no usable solution returned'}."
                ),
                f"تعذر حل نموذج إعادة الطلب: {solution.message or 'لم يُرجَع حل صالح'}.",
                relaxations=relaxations,
                solver_code=solution.raw_status,
            )

        optimal_qty = self._order_quantities(request, solution.x, effective_moq)
        verified, violation = self._verify_plan(
            request,
            optimal_qty,
            cash_limit=cash_limit,
            storage_limit=storage_capacity_effective,
            effective_moq=effective_moq,
        )
        if not verified:
            floored = [
                min(max(int(np.floor(float(solution.x[i]) + 1e-6)), 0), int(sku.max_order_qty))
                for i, sku in enumerate(request.skus)
            ]
            floored_ok, floored_violation = self._verify_plan(
                request,
                floored,
                cash_limit=cash_limit,
                storage_limit=storage_capacity_effective,
                effective_moq=effective_moq,
            )
            if floored_ok:
                optimal_qty = floored
                verified, violation = True, floored_violation

        allocations, decision_vars, optimal_profit = self._build_allocations(
            request, baseline_qty, optimal_qty
        )
        decision_vars["baseline_cash_used"] = round(baseline_cash, 2)
        decision_vars["baseline_cash_feasible"] = (
            1.0 if baseline_cash <= request.working_capital_limit + _EPS else 0.0
        )
        baseline_storage = sum(
            sku.storage_units_per_item * (sku.current_stock + qty)
            for sku, qty in zip(request.skus, baseline_qty, strict=True)
        )
        baseline_legal = all(
            qty == 0 or sku.supplier_moq == 0 or qty >= sku.supplier_moq
            for sku, qty in zip(request.skus, baseline_qty, strict=True)
        )
        storage_ok = (
            request.storage_capacity_units is None
            or baseline_storage <= request.storage_capacity_units + _EPS
        )
        baseline_feasible = bool(
            decision_vars["baseline_cash_feasible"] and storage_ok and baseline_legal
        )
        decision_vars.update(
            uplift_decision_variables(
                baseline_feasible=baseline_feasible,
                baseline=baseline_profit,
                optimal=optimal_profit,
            )
        )
        decision_vars["cash_limit_effective"] = round(cash_limit, 2)
        if storage_capacity_effective is not None:
            decision_vars["storage_capacity_effective"] = round(storage_capacity_effective, 2)
        decision_vars["plan_verified"] = 1.0 if verified else 0.0
        decision_vars["plan_max_violation"] = round(violation, 9)
        decision_vars["relaxed_row_count"] = float(len(relaxations))
        decision_vars["solver_status_code"] = (
            float(solution.raw_status) if solution.raw_status is not None else -1.0
        )
        decision_vars["mip_gap"] = float(solution.mip_gap or 0.0)
        decision_vars["objective_recomputed"] = round(optimal_profit, 2)

        storage_used_for_orders: float | None = None
        if storage_capacity is not None:
            storage_used_for_orders = sum(
                sku.storage_units_per_item * qty
                for sku, qty in zip(request.skus, optimal_qty, strict=True)
            )
            decision_vars["storage_used_total"] = round(
                storage_used_for_orders
                + sum(sku.storage_units_per_item * sku.current_stock for sku in request.skus),
                2,
            )

        if not verified:
            return self._failure_result(
                request,
                baseline_profit,
                OptimizationStatus.ERROR,
                (
                    "The returned reorder plan failed independent re-validation "
                    f"(worst violation {violation:.6f}), so it is not reported as a plan."
                ),
                (
                    "فشلت إعادة التحقق المستقلة من خطة إعادة الطلب "
                    f"(أقصى تجاوز {violation:.6f})، ولذلك لا يتم عرضها كخطة صالحة."
                ),
                relaxations=relaxations,
                solver_code=solution.raw_status,
            )

        if baseline_feasible and not uplift_dominates(baseline_profit, optimal_profit):
            return self._failure_result(
                request,
                baseline_profit,
                OptimizationStatus.ERROR,
                (
                    "The returned reorder plan does not dominate the current, executable "
                    f"reorder plan ({optimal_profit:.2f} vs {baseline_profit:.2f}), so it is "
                    "not reported as a plan."
                ),
                (
                    "خطة إعادة الطلب المُعادة لا تتجاوز خطة إعادة الطلب الحالية القابلة للتنفيذ "
                    f"({optimal_profit:.2f} مقابل {baseline_profit:.2f})، ولذلك لا يتم عرضها "
                    "كخطة صالحة."
                ),
                relaxations=relaxations,
                solver_code=solution.raw_status,
            )

        tracker = SensitivityTracker(budget=budget, max_rows=4, cap_ms=250)
        shadow_prices, binding = self._shadow_prices(
            request,
            spec,
            milp_objective=float(solution.objective or 0.0),
            cash_used=decision_vars["cash_used_total"],
            storage_used_for_orders=storage_used_for_orders,
            tracker=tracker,
        )
        decision_vars.update(tracker.decision_variables())
        decision_vars["shadow_price_rows"] = float(len(shadow_prices))
        decision_vars["solve_measured_ms"] = round(budget.elapsed_ms, 3)

        return OptimizationResult(
            model_name=self.model_name,
            solver_backend=self.backend.value,
            status=(
                OptimizationStatus.INFEASIBLE_RELAXED
                if relaxations
                else contract_status(solution.status)
            ),
            currency=request.currency,
            solve_time_ms=0.0,
            baseline_objective=round(baseline_profit, 2),
            optimal_objective=round(optimal_profit, 2),
            objective_uplift=round(optimal_profit - baseline_profit, 2),
            objective_uplift_pct=compute_uplift_pct(baseline_profit, optimal_profit),
            allocations=allocations,
            decision_variables=decision_vars,
            shadow_prices=shadow_prices,
            binding_constraints=binding,
            relaxation_report=(
                RelaxationReport(
                    reason=BilingualText(
                        en=(
                            "The reorder plan cannot be executed as entered: the working "
                            "capital, the storage capacity, or a supplier minimum order "
                            "quantity conflicts with the order ceilings. Below are the minimum "
                            "adjustments needed; the plan shown uses those relaxed limits."
                        ),
                        ar=(
                            "خطة إعادة الطلب غير قابلة للتنفيذ كما أُدخلت: السيولة أو مساحة "
                            "التخزين أو الحد الأدنى لطلب المورد يتعارض مع سقوف الطلب. فيما يلي "
                            "أقل تعديلات مطلوبة، والخطة المعروضة مبنية على هذه الحدود الموسّعة."
                        ),
                    ),
                    relaxations=relaxations,
                )
                if relaxations
                else None
            ),
        )
