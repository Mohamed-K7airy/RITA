from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from core.contracts.common import BilingualText
from core.contracts.optimization import (
    ChannelAllocation,
    ConstraintRelaxation,
    OptimizationModelName,
    OptimizationResult,
    OptimizationStatus,
    PricingCandidateOffer,
    PricingProductMixRequest,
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
    MilpSpec,
    SensitivityTracker,
    SolveBudget,
    SolveStatus,
    canonical_dual,
    compute_uplift_pct,
    contract_status,
    describe_provenance,
    floor_to_decimals,
    run_lp,
    solve_milp,
    uplift_decision_variables,
    uplift_dominates,
)

_EPS = 1e-6
_BINDING_TOL = 1e-4
_INVENTORY_PERTURBATION = 1.0
_FLOOR_PERTURBATION = 0.01
_VOLUME_DECIMALS = 4
_FLOOR_SAFETY = 1e-6


@dataclass(frozen=True)
class _OfferMath:
    offer: PricingCandidateOffer
    var_idx: int
    sku_id: str
    offer_id: str
    net_unit_revenue: float
    unit_contribution: float
    margin_ratio: float
    demand: float
    inventory_limit: float | None

    @property
    def can_sell(self) -> bool:
        if self.demand <= 0.0:
            return False
        return self.inventory_limit is None or self.inventory_limit > 0.0


@dataclass(frozen=True)
class _PlanEvaluation:
    objective: float
    net_revenue: float
    gross_revenue: float
    gross_cost: float
    margin_ratio: float
    units_total: float


def _build_offer_math(
    request: PricingProductMixRequest, inventory_limits: dict[str, float]
) -> list[_OfferMath]:
    offers: list[_OfferMath] = []
    for idx, offer in enumerate(request.candidate_offers):
        net_unit_revenue = offer.selling_price * (1.0 - offer.expected_return_rate)
        unit_contribution = net_unit_revenue - offer.unit_cost
        ratio = unit_contribution / net_unit_revenue if net_unit_revenue > _EPS else -1.0
        raw_limit = inventory_limits.get(offer.sku_id)
        offers.append(
            _OfferMath(
                offer=offer,
                var_idx=idx,
                sku_id=offer.sku_id,
                offer_id=offer.offer_id,
                net_unit_revenue=net_unit_revenue,
                unit_contribution=unit_contribution,
                margin_ratio=float(ratio),
                demand=float(offer.expected_monthly_demand),
                inventory_limit=None if raw_limit is None else float(raw_limit),
            )
        )
    return offers


def _sku_groups(offers: list[_OfferMath]) -> dict[str, list[_OfferMath]]:
    groups: dict[str, list[_OfferMath]] = {}
    for offer in offers:
        groups.setdefault(offer.sku_id, []).append(offer)
    return groups


def _build_spec(
    request: PricingProductMixRequest,
    offers: list[_OfferMath],
    *,
    margin_floor: float,
    inventory_limits: dict[str, float],
) -> MilpSpec:
    n = len(offers)
    size = 2 * n

    c = np.zeros(size, dtype=float)
    c[n:] = [-o.unit_contribution for o in offers]

    integrality = np.zeros(size, dtype=int)
    integrality[:n] = 1

    lower = np.zeros(size, dtype=float)
    upper = np.zeros(size, dtype=float)
    upper[:n] = 1.0
    upper[n:] = [o.demand for o in offers]

    rows: list[np.ndarray] = []
    limits: list[float] = []
    names: list[str] = []

    for offer in offers:
        row = np.zeros(size, dtype=float)
        row[offer.var_idx] = -offer.demand
        row[n + offer.var_idx] = 1.0
        rows.append(row)
        limits.append(0.0)
        names.append(f"demand_link:{offer.offer_id}")

    for sku_id, group in _sku_groups(offers).items():
        row = np.zeros(size, dtype=float)
        row[[o.var_idx for o in group]] = 1.0
        rows.append(row)
        limits.append(1.0)
        names.append(f"offer_integrity:{sku_id}")

    for sku_id, group in _sku_groups(offers).items():
        if sku_id not in inventory_limits:
            continue
        row = np.zeros(size, dtype=float)
        row[[n + o.var_idx for o in group]] = 1.0
        rows.append(row)
        limits.append(float(inventory_limits[sku_id]))
        names.append(f"inventory_limit:{sku_id}")

    floor_row = np.zeros(size, dtype=float)
    for offer in offers:
        floor_row[n + offer.var_idx] = (
            margin_floor * offer.net_unit_revenue - offer.unit_contribution
        )
    rows.append(floor_row)
    limits.append(0.0)
    names.append("min_gross_margin_ratio")

    return MilpSpec(
        c=c,
        integrality=integrality,
        lower=lower,
        upper=upper,
        a_ub=np.vstack(rows) if rows else np.zeros((0, size), dtype=float),
        b_ub=np.array(limits, dtype=float),
        row_names=tuple(names),
    )


def _evaluate_plan(offers: list[_OfferMath], volumes: dict[str, float]) -> _PlanEvaluation:
    objective = 0.0
    net_revenue = 0.0
    gross_revenue = 0.0
    gross_cost = 0.0
    units_total = 0.0
    for offer in offers:
        units = max(0.0, float(volumes.get(offer.offer_id, 0.0)))
        if units <= 0.0:
            continue
        objective += offer.unit_contribution * units
        net_revenue += offer.net_unit_revenue * units
        gross_revenue += offer.offer.selling_price * units
        gross_cost += offer.offer.unit_cost * units
        units_total += units
    ratio = objective / net_revenue if net_revenue > _EPS else 0.0
    return _PlanEvaluation(
        objective=objective,
        net_revenue=net_revenue,
        gross_revenue=gross_revenue,
        gross_cost=gross_cost,
        margin_ratio=ratio,
        units_total=units_total,
    )


def _verify_plan(
    offers: list[_OfferMath],
    volumes: dict[str, float],
    *,
    margin_floor: float,
    inventory_limits: dict[str, float],
) -> tuple[bool, float]:
    violation = 0.0
    per_sku: dict[str, float] = {}
    active_per_sku: dict[str, int] = {}
    for offer in offers:
        units = float(volumes.get(offer.offer_id, 0.0))
        violation = max(violation, -units, units - offer.demand)
        per_sku[offer.sku_id] = per_sku.get(offer.sku_id, 0.0) + units
        if units > 0.0:
            active_per_sku[offer.sku_id] = active_per_sku.get(offer.sku_id, 0) + 1
    if active_per_sku:
        violation = max(violation, float(max(active_per_sku.values()) - 1))
    for sku_id, used in per_sku.items():
        if sku_id in inventory_limits:
            violation = max(violation, used - float(inventory_limits[sku_id]))
    plan = _evaluate_plan(offers, volumes)
    violation = max(violation, margin_floor * plan.net_revenue - plan.objective)
    return violation <= _BINDING_TOL, violation


class PricingProductMixSolver(BaseOptimizationSolver[PricingProductMixRequest]):
    """Model #2: choose price tiers / bundles and volumes to maximize contribution."""

    model_name = OptimizationModelName.PRICING_PRODUCT_MIX
    request_type = PricingProductMixRequest

    @staticmethod
    def _volumes_from_solution(offers: list[_OfferMath], x: np.ndarray) -> dict[str, float]:
        n = len(offers)
        raw = [max(0.0, float(x[n + o.var_idx])) for o in offers]
        floored = floor_to_decimals(raw, _VOLUME_DECIMALS)
        return {offer.offer_id: vol for offer, vol in zip(offers, floored, strict=True)}

    @staticmethod
    def _active_offers(offers: list[_OfferMath], volumes: dict[str, float]) -> list[str]:
        return [o.offer_id for o in offers if volumes.get(o.offer_id, 0.0) > 0.0]

    def _baseline_volumes(self, offers: list[_OfferMath]) -> dict[str, float]:
        volumes = {offer.offer_id: 0.0 for offer in offers}
        for group in _sku_groups(offers).values():
            current = [o for o in group if o.offer.is_current_offer]
            if not current:
                continue
            best = max(current, key=lambda o: (o.unit_contribution, o.offer_id))
            units = best.demand
            if best.inventory_limit is not None:
                units = min(units, max(0.0, best.inventory_limit))
            volumes[best.offer_id] = units
        return volumes

    def _build_allocations(
        self,
        offers: list[_OfferMath],
        baseline_volumes: dict[str, float],
        optimal_volumes: dict[str, float],
    ) -> tuple[list[ChannelAllocation], dict[str, float]]:
        allocations: list[ChannelAllocation] = []
        decision_vars: dict[str, float] = {}
        for offer in offers:
            base_units = baseline_volumes.get(offer.offer_id, 0.0)
            opt_units = optimal_volumes.get(offer.offer_id, 0.0)
            price = offer.offer.selling_price
            allocations.append(
                ChannelAllocation(
                    channel_id=offer.offer_id,
                    current_spend=round(price * base_units, 2),
                    optimal_spend=round(price * opt_units, 2),
                    delta_spend=round(price * (opt_units - base_units), 2),
                    expected_orders_current=round(base_units, 4),
                    expected_orders_optimal=round(opt_units, 4),
                    expected_profit_contribution_current=round(
                        offer.unit_contribution * base_units, 2
                    ),
                    expected_profit_contribution_optimal=round(
                        offer.unit_contribution * opt_units, 2
                    ),
                )
            )
            decision_vars[f"active:{offer.offer_id}"] = 1.0 if opt_units > 0.0 else 0.0
            decision_vars[f"units:{offer.offer_id}"] = round(opt_units, 4)
            decision_vars[f"unit_contribution:{offer.offer_id}"] = round(
                offer.unit_contribution, 4
            )
            decision_vars[f"unit_margin_ratio:{offer.offer_id}"] = round(
                max(0.0, offer.margin_ratio), 6
            )
        return allocations, decision_vars

    @staticmethod
    def _repair_volumes(
        offers: list[_OfferMath],
        volumes: dict[str, float],
        *,
        margin_floor: float,
    ) -> dict[str, float]:
        plan = _evaluate_plan(offers, volumes)
        if margin_floor * plan.net_revenue - plan.objective <= _BINDING_TOL:
            return volumes
        adjusted = dict(volumes)
        thin = [
            o
            for o in offers
            if volumes.get(o.offer_id, 0.0) > 0.0 and o.margin_ratio < margin_floor
        ]
        if not thin:
            return adjusted
        low, high = 0.0, 1.0
        for _ in range(60):
            mid = (low + high) / 2.0
            for offer in thin:
                adjusted[offer.offer_id] = volumes[offer.offer_id] * mid
            plan = _evaluate_plan(offers, adjusted)
            if margin_floor * plan.net_revenue - plan.objective <= 0.0:
                low = mid
            else:
                high = mid
        for offer in thin:
            adjusted[offer.offer_id] = floor_to_decimals(
                [volumes[offer.offer_id] * low], _VOLUME_DECIMALS
            )[0]
        return adjusted

    def _shadow_prices(
        self,
        request: PricingProductMixRequest,
        offers: list[_OfferMath],
        spec: MilpSpec,
        *,
        inventory_limits: dict[str, float],
        margin_floor: float,
        milp_objective: float,
        optimal_volumes: dict[str, float],
        tracker: SensitivityTracker,
    ) -> tuple[list[ShadowPrice], list[str]]:
        shadow_prices: list[ShadowPrice] = []
        binding: list[str] = []
        base_objective = -float(milp_objective)

        def _objective_at(perturbed: MilpSpec) -> float | None:
            sol = solve_milp(perturbed, tracker.slice_ms(), self.backend)
            if not sol.has_plan or sol.objective is None:
                return None
            return -float(sol.objective)

        used_by_sku: dict[str, float] = {}
        for offer in offers:
            used_by_sku[offer.sku_id] = used_by_sku.get(offer.sku_id, 0.0) + optimal_volumes.get(
                offer.offer_id, 0.0
            )

        floor_plan = _evaluate_plan(offers, optimal_volumes)
        candidates: list[tuple[str, float, str]] = []
        for sku_id, limit in inventory_limits.items():
            row_name = f"inventory_limit:{sku_id}"
            if row_name not in spec.row_names:
                continue
            candidates.append(
                (row_name, float(limit) - used_by_sku.get(sku_id, 0.0), "inventory")
            )
        floor_slack = floor_plan.objective - margin_floor * floor_plan.net_revenue
        if floor_plan.net_revenue > _EPS:
            floor_slack /= floor_plan.net_revenue
        candidates.append(("min_gross_margin_ratio", floor_slack, "floor"))

        for row_name, slack, kind in candidates:
            is_tight = slack <= _BINDING_TOL
            if not is_tight:
                shadow_prices.append(
                    ShadowPrice(
                        constraint_name=row_name,
                        is_binding=False,
                        dual_value=0.0,
                        slack=round(max(0.0, slack), 6),
                        unit_description=describe_provenance(
                            constraint_unit_description(row_name, request.currency), "inactive"
                        ),
                    )
                )
                continue

            dual: float | None
            if kind == "inventory":
                sku_id = row_name.split(":", 1)[1]
                limit = float(inventory_limits[sku_id])
                dual = tracker.probe(
                    base_objective=base_objective,
                    solve_at=lambda step, _row=row_name, _limit=limit: _objective_at(
                        spec.with_row_limit(_row, _limit + step)
                    ),
                    delta=_INVENTORY_PERTURBATION,
                )
            else:
                per_unit = tracker.probe(
                    base_objective=base_objective,
                    solve_at=lambda step: _objective_at(
                        _build_spec(
                            request,
                            offers,
                            margin_floor=max(0.0, margin_floor - step),
                            inventory_limits=inventory_limits,
                        )
                    ),
                    delta=_FLOOR_PERTURBATION,
                )
                dual = None if per_unit is None else per_unit * _FLOOR_PERTURBATION

            if dual is None:
                continue
            is_binding = dual > _EPS
            if is_binding:
                binding.append(row_name)
            shadow_prices.append(
                ShadowPrice(
                    constraint_name=row_name,
                    is_binding=is_binding,
                    dual_value=canonical_dual(dual),
                    slack=round(max(0.0, slack), 4),
                    unit_description=describe_provenance(
                        constraint_unit_description(row_name, request.currency), "estimated"
                    ),
                )
            )
        return shadow_prices, binding

    @staticmethod
    def _sellable_offers(offers: list[_OfferMath]) -> list[_OfferMath]:
        return [o for o in offers if o.can_sell and o.unit_contribution > _EPS]

    @staticmethod
    def _closed_form_floor_reduction(
        offers: list[_OfferMath], margin_floor: float
    ) -> float | None:
        """Fast path: the minimum floor reduction is `floor - max(sellable own ratio)`."""
        sellable = PricingProductMixSolver._sellable_offers(offers)
        if not sellable:
            return None
        best = max(o.margin_ratio for o in sellable)
        return max(0.0, margin_floor - max(0.0, best))

    def _elastic_floor_violation(
        self,
        offers: list[_OfferMath],
        *,
        margin_floor: float,
        inventory_limits: dict[str, float],
        time_limit_ms: int,
    ) -> float | None:
        """Minimum floor violation of any non-empty plan, from a net-revenue-normalised LP."""
        sellable = self._sellable_offers(offers)
        if not sellable:
            return None
        sellable_idx = {o.var_idx for o in sellable}
        n = len(offers)
        scale_idx = n
        slack_idx = n + 1
        size = n + 2

        c = np.zeros(size, dtype=float)
        c[slack_idx] = 1.0

        revenue_row = np.zeros(size, dtype=float)
        for offer in offers:
            revenue_row[offer.var_idx] = offer.net_unit_revenue
        floor_row = np.zeros(size, dtype=float)
        for offer in offers:
            floor_row[offer.var_idx] = (
                margin_floor * offer.net_unit_revenue - offer.unit_contribution
            )
        floor_row[slack_idx] = -1.0

        rows: list[np.ndarray] = [revenue_row, -revenue_row, floor_row]
        limits: list[float] = [1.0, -1.0, 0.0]

        for offer in offers:
            row = np.zeros(size, dtype=float)
            row[offer.var_idx] = 1.0
            row[scale_idx] = -offer.demand
            rows.append(row)
            limits.append(0.0)

        for sku_id, group in _sku_groups(offers).items():
            if sku_id not in inventory_limits:
                continue
            row = np.zeros(size, dtype=float)
            row[[o.var_idx for o in group]] = 1.0
            row[scale_idx] = -float(inventory_limits[sku_id])
            rows.append(row)
            limits.append(0.0)

        floor_cap = np.zeros(size, dtype=float)
        floor_cap[slack_idx] = 1.0
        rows.append(floor_cap)
        limits.append(float(margin_floor))

        bounds: list[tuple[float, float | None]] = [(0.0, None)] * size
        for offer in offers:
            if offer.var_idx not in sellable_idx:
                bounds[offer.var_idx] = (0.0, 0.0)

        res = run_lp(
            backend=self.backend,
            c=c,
            a_ub=np.vstack(rows),
            b_ub=np.array(limits, dtype=float),
            bounds=bounds,
            time_limit_ms=time_limit_ms,
        )
        if not res.has_plan or res.x is None:
            return None
        return float(max(0.0, res.x[slack_idx]))

    def _floor_reduction(
        self,
        offers: list[_OfferMath],
        *,
        margin_floor: float,
        inventory_limits: dict[str, float],
        time_limit_ms: int,
    ) -> float | None:
        """Minimum floor reduction to re-solve at, taken from the elastic program."""
        violation = self._elastic_floor_violation(
            offers,
            margin_floor=margin_floor,
            inventory_limits=inventory_limits,
            time_limit_ms=time_limit_ms,
        )
        if violation is None:
            violation = self._closed_form_floor_reduction(offers, margin_floor)
        if violation is None or violation <= _EPS:
            return None
        return min(margin_floor, violation + _FLOOR_SAFETY)

    def _failure_result(
        self,
        request: PricingProductMixRequest,
        baseline_plan: _PlanEvaluation,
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
            baseline_objective=round(baseline_plan.objective, 2),
            optimal_objective=round(baseline_plan.objective, 2),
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

    def _solve_impl(self, request: PricingProductMixRequest) -> OptimizationResult:
        budget = SolveBudget(request.time_limit_ms)
        inventory_limits = {
            sku: float(limit) for sku, limit in request.inventory_limits_by_sku.items()
        }
        offers = _build_offer_math(request, inventory_limits)
        baseline_volumes = self._baseline_volumes(offers)
        baseline_plan = _evaluate_plan(offers, baseline_volumes)
        margin_floor = request.min_gross_margin_ratio

        relaxations: list[ConstraintRelaxation] = []
        for sku_id, limit in inventory_limits.items():
            if limit >= 0.0:
                continue
            relaxations.append(
                build_constraint_relaxation(
                    constraint_name=f"inventory_limit:{sku_id}",
                    current_limit=limit,
                    required_relaxation=abs(limit),
                    currency=request.currency,
                )
            )
            inventory_limits[sku_id] = 0.0
        offers = _build_offer_math(request, inventory_limits)

        spec = _build_spec(
            request, offers, margin_floor=margin_floor, inventory_limits=inventory_limits
        )
        solution = solve_milp(spec, budget.stage_ms(reserve_ms=60), self.backend)

        if solution.status == SolveStatus.INFEASIBLE:
            return self._failure_result(
                request,
                baseline_plan,
                OptimizationStatus.INFEASIBLE,
                (
                    "No price and volume plan satisfies the inventory limits and the minimum "
                    "gross-margin floor together."
                ),
                (
                    "لا توجد خطة تسعير وكميات تحقق حدود المخزون والحد الأدنى لهامش الربح "
                    "الإجمالي معًا."
                ),
                relaxations=relaxations,
                solver_code=solution.raw_status,
            )

        if solution.status == SolveStatus.UNBOUNDED:
            return self._failure_result(
                request,
                baseline_plan,
                OptimizationStatus.ERROR,
                (
                    "The pricing model is unbounded: an offer has no finite demand ceiling, so "
                    "no finite plan can be optimal."
                ),
                (
                    "نموذج التسعير غير محدود: أحد العروض بلا سقف طلب نهائي، فلا توجد خطة محدودة "
                    "تكون مثالية."
                ),
                solver_code=solution.raw_status,
            )
        if solution.status == SolveStatus.ERROR or not solution.has_plan or solution.x is None:
            return self._failure_result(
                request,
                baseline_plan,
                OptimizationStatus.ERROR,
                f"The pricing solver failed: {solution.message or 'no usable solution returned'}.",
                f"تعذر حل نموذج التسعير: {solution.message or 'لم يُرجَع حل صالح'}.",
                relaxations=relaxations,
                solver_code=solution.raw_status,
            )

        optimal_volumes = self._volumes_from_solution(offers, solution.x)
        optimal_plan = _evaluate_plan(offers, optimal_volumes)
        best_ratio = max(
            (o.margin_ratio for o in offers if o.can_sell and o.unit_contribution > _EPS),
            default=float("-inf"),
        )

        if optimal_plan.units_total <= _EPS and best_ratio > float("-inf"):
            reduction = self._floor_reduction(
                offers,
                margin_floor=margin_floor,
                inventory_limits=inventory_limits,
                time_limit_ms=budget.stage_ms(reserve_ms=30, cap_ms=400),
            )
            if reduction is not None:
                relaxations.append(
                    build_floor_relaxation(
                        constraint_name="min_gross_margin_ratio",
                        current_floor=margin_floor,
                        required_reduction=reduction,
                        currency=request.currency,
                        kind="ratio",
                    )
                )
                margin_floor = max(0.0, margin_floor - reduction)
                spec = _build_spec(
                    request, offers, margin_floor=margin_floor, inventory_limits=inventory_limits
                )
                retry = solve_milp(spec, budget.stage_ms(reserve_ms=30, cap_ms=400), self.backend)
                if retry.has_plan and retry.x is not None:
                    solution = retry
                    optimal_volumes = self._volumes_from_solution(offers, solution.x)
                    optimal_plan = _evaluate_plan(offers, optimal_volumes)

        optimal_volumes = self._repair_volumes(
            offers, optimal_volumes, margin_floor=margin_floor
        )
        optimal_plan = _evaluate_plan(offers, optimal_volumes)
        verified, violation = _verify_plan(
            offers,
            optimal_volumes,
            margin_floor=margin_floor,
            inventory_limits=inventory_limits,
        )

        allocations, decision_vars = self._build_allocations(
            offers, baseline_volumes, optimal_volumes
        )
        decision_vars["units_total"] = round(optimal_plan.units_total, 4)
        decision_vars["net_revenue_total"] = round(optimal_plan.net_revenue, 2)
        decision_vars["gross_margin_ratio"] = round(optimal_plan.margin_ratio, 6)
        decision_vars["baseline_gross_margin_ratio"] = round(baseline_plan.margin_ratio, 6)
        decision_vars["best_achievable_margin_ratio"] = (
            round(best_ratio, 6) if best_ratio > float("-inf") else -1.0
        )
        decision_vars["active_offer_count"] = float(
            len(self._active_offers(offers, optimal_volumes))
        )
        decision_vars["plan_verified"] = 1.0 if verified else 0.0
        decision_vars["plan_max_violation"] = round(violation, 9)
        decision_vars["relaxed_row_count"] = float(len(relaxations))
        decision_vars["solver_status_code"] = (
            float(solution.raw_status) if solution.raw_status is not None else -1.0
        )
        decision_vars["mip_gap"] = float(solution.mip_gap or 0.0)
        baseline_feasible = _verify_plan(
            offers,
            baseline_volumes,
            margin_floor=request.min_gross_margin_ratio,
            inventory_limits={
                sku: float(limit) for sku, limit in request.inventory_limits_by_sku.items()
            },
        )[0]
        rounding_allowance = 10.0 ** (-_VOLUME_DECIMALS) * sum(
            max(0.0, offer.unit_contribution) for offer in offers
        )
        decision_vars.update(
            uplift_decision_variables(
                baseline_feasible=baseline_feasible,
                baseline=baseline_plan.objective,
                optimal=optimal_plan.objective,
                allowance=rounding_allowance,
            )
        )

        if not verified:
            return self._failure_result(
                request,
                baseline_plan,
                OptimizationStatus.ERROR,
                (
                    "The returned price plan failed independent re-validation "
                    f"(worst violation {violation:.6f}), so it is not reported as a plan."
                ),
                (
                    "فشلت إعادة التحقق المستقلة من خطة التسعير "
                    f"(أقصى تجاوز {violation:.6f})، ولذلك لا يتم عرضها كخطة صالحة."
                ),
                relaxations=relaxations,
                solver_code=solution.raw_status,
            )

        if baseline_feasible and not uplift_dominates(
            baseline_plan.objective, optimal_plan.objective, rounding_allowance
        ):
            return self._failure_result(
                request,
                baseline_plan,
                OptimizationStatus.ERROR,
                (
                    "The returned price plan does not dominate the current, executable price "
                    f"plan ({optimal_plan.objective:.2f} vs {baseline_plan.objective:.2f}), so "
                    "it is not reported as a plan."
                ),
                (
                    "خطة التسعير المُعادة لا تتجاوز خطة التسعير الحالية القابلة للتنفيذ "
                    f"({optimal_plan.objective:.2f} مقابل {baseline_plan.objective:.2f})، ولذلك "
                    "لا يتم عرضها كخطة صالحة."
                ),
                relaxations=relaxations,
                solver_code=solution.raw_status,
            )

        tracker = SensitivityTracker(budget=budget, max_rows=4, cap_ms=250)
        shadow_prices, binding = self._shadow_prices(
            request,
            offers,
            spec,
            inventory_limits=inventory_limits,
            margin_floor=margin_floor,
            milp_objective=float(solution.objective or 0.0),
            optimal_volumes=optimal_volumes,
            tracker=tracker,
        )
        decision_vars.update(tracker.decision_variables())
        decision_vars["shadow_price_rows"] = float(len(shadow_prices))
        decision_vars["solve_measured_ms"] = round(budget.elapsed_ms, 3)
        decision_vars["objective_recomputed"] = round(optimal_plan.objective, 2)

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
            baseline_objective=round(baseline_plan.objective, 2),
            optimal_objective=round(optimal_plan.objective, 2),
            objective_uplift=round(optimal_plan.objective - baseline_plan.objective, 2),
            objective_uplift_pct=compute_uplift_pct(
                baseline_plan.objective, optimal_plan.objective
            ),
            allocations=allocations,
            decision_variables=decision_vars,
            shadow_prices=shadow_prices,
            binding_constraints=binding,
            relaxation_report=(
                RelaxationReport(
                    reason=BilingualText(
                        en=(
                            "The strict price plan cannot be sold as entered: the inventory "
                            "limits and the minimum gross-margin floor cannot both hold. Below "
                            "are the minimum adjustments needed; the plan shown uses those "
                            "relaxed limits."
                        ),
                        ar=(
                            "لا يمكن تنفيذ خطة التسعير كما أُدخلت: حدود المخزون والحد الأدنى "
                            "لهامش الربح الإجمالي لا يتحققان معًا. فيما يلي أقل تعديلات مطلوبة، "
                            "والخطة المعروضة مبنية على هذه الحدود الموسّعة."
                        ),
                    ),
                    relaxations=relaxations,
                )
                if relaxations
                else None
            ),
        )
