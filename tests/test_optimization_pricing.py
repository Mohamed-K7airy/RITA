from __future__ import annotations

import random

import pytest

from core.contracts import (
    Currency,
    OptimizationModelName,
    OptimizationStatus,
    PricingCandidateOffer,
    PricingProductMixRequest,
)
from core.optimization import OptimizationRegistry, PricingProductMixSolver
from core.optimization.models.pricing_product_mix import _build_offer_math


def _sample_offers() -> list[PricingCandidateOffer]:
    return [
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
        PricingCandidateOffer(
            offer_id="cap_149",
            sku_id="SKU_CAP",
            selling_price=149.0,
            unit_cost=70.0,
            expected_return_rate=0.05,
            expected_monthly_demand=300.0,
            is_current_offer=True,
        ),
    ]


def _sample_request(**overrides: object) -> PricingProductMixRequest:
    payload: dict[str, object] = {
        "business_id": "biz_pricing",
        "currency": Currency.EGP,
        "min_gross_margin_ratio": 0.25,
        "inventory_limits_by_sku": {"SKU_TSHIRT": 400, "SKU_HOODIE": 150},
        "candidate_offers": _sample_offers(),
    }
    payload.update(overrides)
    return PricingProductMixRequest(**payload)  # type: ignore[arg-type]


def test_pricing_mix_improves_baseline_and_keeps_one_tier_per_sku() -> None:
    solver = PricingProductMixSolver()
    req = _sample_request()
    res = solver.solve(req)

    assert res.status == OptimizationStatus.OPTIMAL
    assert res.model_name == OptimizationModelName.PRICING_PRODUCT_MIX
    assert res.solver_backend == solver.backend.value
    assert res.solve_time_ms < 2000.0
    assert res.optimal_objective > res.baseline_objective
    assert res.objective_uplift > 0.0

    offer_map = {o.offer_id: o for o in req.candidate_offers}
    units = {
        oid: res.decision_variables[f"units:{oid}"] for oid in offer_map
    }

    for sku in {o.sku_id for o in req.candidate_offers}:
        active = sum(
            1.0
            for o in req.candidate_offers
            if o.sku_id == sku and res.decision_variables[f"active:{o.offer_id}"] > 0.0
        )
        assert active <= 1.0

    for oid, qty in units.items():
        offer = offer_map[oid]
        assert qty <= offer.expected_monthly_demand + 1e-6
        limit = req.inventory_limits_by_sku.get(offer.sku_id)
        if limit is not None:
            sku_total = sum(
                units[o.offer_id] for o in req.candidate_offers if o.sku_id == offer.sku_id
            )
            assert sku_total <= limit + 1e-6

    contribution = sum(
        (o.selling_price * (1 - o.expected_return_rate) - o.unit_cost) * units[o.offer_id]
        for o in req.candidate_offers
    )
    net_revenue = sum(
        o.selling_price * (1 - o.expected_return_rate) * units[o.offer_id]
        for o in req.candidate_offers
    )
    assert res.optimal_objective == pytest.approx(contribution, abs=1.0)
    if net_revenue > 0:
        assert contribution / net_revenue >= req.min_gross_margin_ratio - 1e-6


def test_inventory_shadow_price_matches_finite_difference() -> None:
    solver = PricingProductMixSolver()
    req = _sample_request(
        candidate_offers=[
            PricingCandidateOffer(
                offer_id="only",
                sku_id="S1",
                selling_price=100.0,
                unit_cost=40.0,
                expected_return_rate=0.0,
                expected_monthly_demand=1000.0,
                is_current_offer=True,
            )
        ],
        inventory_limits_by_sku={"S1": 300},
        min_gross_margin_ratio=0.2,
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.OPTIMAL
    assert "inventory_limit:S1" in res.binding_constraints
    dual = {sp.constraint_name: sp for sp in res.shadow_prices}["inventory_limit:S1"].dual_value
    assert dual == pytest.approx(60.0, abs=0.5)

    plus_one = solver.solve(req.model_copy(update={"inventory_limits_by_sku": {"S1": 301}}))
    empirical = plus_one.optimal_objective - res.optimal_objective
    assert empirical == pytest.approx(dual, abs=0.05)


def test_margin_floor_shadow_price_matches_finite_difference() -> None:
    solver = PricingProductMixSolver()
    req = PricingProductMixRequest(
        business_id="biz_floor",
        currency=Currency.EGP,
        min_gross_margin_ratio=0.45,
        candidate_offers=[
            PricingCandidateOffer(
                offer_id="rich",
                sku_id="S1",
                selling_price=100.0,
                unit_cost=40.0,
                expected_return_rate=0.0,
                expected_monthly_demand=100.0,
            ),
            PricingCandidateOffer(
                offer_id="thin",
                sku_id="S2",
                selling_price=100.0,
                unit_cost=85.0,
                expected_return_rate=0.0,
                expected_monthly_demand=1000.0,
            ),
        ],
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.OPTIMAL
    assert "min_gross_margin_ratio" in res.binding_constraints
    dual = {
        sp.constraint_name: sp for sp in res.shadow_prices
    }["min_gross_margin_ratio"].dual_value
    assert dual > 0.0

    relaxed = solver.solve(req.model_copy(update={"min_gross_margin_ratio": 0.44}))
    empirical = relaxed.optimal_objective - res.optimal_objective
    assert empirical == pytest.approx(dual, abs=0.05)


def test_unreachable_margin_floor_returns_relaxation_instead_of_empty_plan() -> None:
    solver = PricingProductMixSolver()
    req = _sample_request(min_gross_margin_ratio=0.95)
    res = solver.solve(req)

    assert res.status == OptimizationStatus.INFEASIBLE_RELAXED
    assert res.relaxation_report is not None
    assert res.relaxation_report.reason.en
    assert res.relaxation_report.reason.ar
    rel = res.relaxation_report.relaxations[0]
    assert rel.constraint_name == "min_gross_margin_ratio"
    assert rel.suggested_new_limit < rel.current_limit
    assert rel.suggested_new_limit == pytest.approx(0.5277, abs=1e-3)
    assert rel.explanation.ar

    fixed = solver.solve(
        req.model_copy(update={"min_gross_margin_ratio": rel.suggested_new_limit})
    )
    assert fixed.status == OptimizationStatus.OPTIMAL
    assert fixed.decision_variables["units_total"] > 0.0


def test_returns_kill_contribution_so_the_offer_is_not_sold() -> None:
    solver = PricingProductMixSolver()
    req = PricingProductMixRequest(
        business_id="biz_returns",
        currency=Currency.EGP,
        min_gross_margin_ratio=0.0,
        candidate_offers=[
            PricingCandidateOffer(
                offer_id="free_returns",
                sku_id="S1",
                selling_price=200.0,
                unit_cost=90.0,
                expected_return_rate=0.6,
                expected_monthly_demand=500.0,
                is_current_offer=True,
            ),
            PricingCandidateOffer(
                offer_id="tight_returns",
                sku_id="S2",
                selling_price=200.0,
                unit_cost=90.0,
                expected_return_rate=0.1,
                expected_monthly_demand=500.0,
            ),
        ],
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.OPTIMAL
    assert res.decision_variables["units:free_returns"] == 0.0
    assert res.decision_variables["units:tight_returns"] > 0.0
    assert res.optimal_objective > res.baseline_objective


def test_negative_inventory_limit_is_reported_as_relaxation() -> None:
    solver = PricingProductMixSolver()
    res = solver.solve(_sample_request(inventory_limits_by_sku={"SKU_TSHIRT": -5}))

    assert res.status == OptimizationStatus.INFEASIBLE_RELAXED
    assert res.relaxation_report is not None
    assert res.relaxation_report.relaxations[0].constraint_name == "inventory_limit:SKU_TSHIRT"
    assert res.relaxation_report.relaxations[0].required_relaxation == pytest.approx(5.0)


def test_pricing_never_exceeds_time_limit_and_registry_dispatches() -> None:
    reg = OptimizationRegistry()
    res = reg.solve(OptimizationModelName.PRICING_PRODUCT_MIX, _sample_request(time_limit_ms=200))
    assert res.status == OptimizationStatus.OPTIMAL
    assert res.solve_time_ms < 2000.0
    assert res.provenance_type.value == "optimized"
    pool = res.verified_number_pool()
    assert "or:optimal_objective" in pool
    assert any(key.startswith("or:shadow:") for key in pool)


def _largest_floor_that_sells(
    solver: PricingProductMixSolver, req: PricingProductMixRequest
) -> float:
    low, high = 0.0, req.min_gross_margin_ratio
    for _ in range(24):
        mid = (low + high) / 2.0
        probe = solver.solve(req.model_copy(update={"min_gross_margin_ratio": mid}))
        sells = (
            probe.status == OptimizationStatus.OPTIMAL
            and probe.decision_variables["units_total"] > 0.0
        )
        if sells:
            low = mid
        else:
            high = mid
    return low


def test_floor_relaxation_is_the_minimum_feasible_floor_and_sells() -> None:
    solver = PricingProductMixSolver()
    req = _sample_request(min_gross_margin_ratio=0.95)
    res = solver.solve(req)

    assert res.status == OptimizationStatus.INFEASIBLE_RELAXED
    assert res.decision_variables["plan_verified"] == 1.0
    assert res.decision_variables["units_total"] > 0.0
    assert res.optimal_objective > 0.0
    assert res.decision_variables["gross_margin_ratio"] >= (
        res.relaxation_report.relaxations[0].suggested_new_limit - 1e-6
    )

    minimum = _largest_floor_that_sells(solver, req)
    suggested = res.relaxation_report.relaxations[0].suggested_new_limit
    assert suggested == pytest.approx(minimum, abs=1e-4)
    assert suggested < req.min_gross_margin_ratio


def test_reported_plan_is_revalidated_against_every_structural_row() -> None:
    solver = PricingProductMixSolver()
    req = _sample_request()
    res = solver.solve(req)

    assert res.decision_variables["plan_verified"] == 1.0
    assert res.decision_variables["plan_max_violation"] <= 1e-4

    units = {
        offer.offer_id: res.decision_variables[f"units:{offer.offer_id}"]
        for offer in req.candidate_offers
    }
    for offer in req.candidate_offers:
        assert units[offer.offer_id] <= offer.expected_monthly_demand + 1e-6
    for sku in {offer.sku_id for offer in req.candidate_offers}:
        active = sum(
            1.0
            for offer in req.candidate_offers
            if offer.sku_id == sku and units[offer.offer_id] > 0.0
        )
        assert active <= 1.0
        limit = req.inventory_limits_by_sku.get(sku)
        if limit is not None:
            assert sum(units[o.offer_id] for o in req.candidate_offers if o.sku_id == sku) <= (
                limit + 1e-6
            )
    contribution = sum(
        (o.selling_price * (1 - o.expected_return_rate) - o.unit_cost) * units[o.offer_id]
        for o in req.candidate_offers
    )
    assert res.optimal_objective == pytest.approx(contribution, abs=1.0)


def test_elastic_floor_program_matches_the_closed_form_fast_path() -> None:
    rng = random.Random(20261214)
    solver = PricingProductMixSolver()

    for idx in range(40):
        offers = [
            PricingCandidateOffer(
                offer_id=f"o{i}",
                sku_id=f"S{i}",
                selling_price=round(rng.uniform(50.0, 500.0), 2),
                unit_cost=0.0,
                expected_return_rate=round(rng.uniform(0.0, 0.3), 3),
                expected_monthly_demand=round(rng.uniform(0.0, 800.0), 2),
                is_current_offer=True,
            )
            for i in range(rng.randint(1, 4))
        ]
        offers = [
            offer.model_copy(
                update={"unit_cost": round(offer.selling_price * rng.uniform(0.2, 0.98), 2)}
            )
            for offer in offers
        ]
        limits = {f"S{i}": float(rng.choice([0, 50, 300])) for i in range(len(offers))}
        floor = round(rng.uniform(0.0, 1.0), 3)
        request = PricingProductMixRequest(
            business_id=f"biz_elastic_{idx}",
            currency=Currency.EGP,
            min_gross_margin_ratio=floor,
            inventory_limits_by_sku={k: int(v) for k, v in limits.items()},
            candidate_offers=offers,
        )
        offer_math = _build_offer_math(request, limits)
        elastic = solver._elastic_floor_violation(
            offer_math, margin_floor=floor, inventory_limits=limits, time_limit_ms=1500
        )
        closed = solver._closed_form_floor_reduction(offer_math, floor)

        assert (elastic is None) == (closed is None)
        if elastic is not None:
            assert elastic == pytest.approx(closed, abs=1e-6)


def test_floor_repair_is_quantified_by_the_elastic_program_and_verified() -> None:
    solver = PricingProductMixSolver()
    request = _sample_request(min_gross_margin_ratio=0.95)
    res = solver.solve(request)

    assert res.status == OptimizationStatus.INFEASIBLE_RELAXED
    assert res.decision_variables["plan_verified"] == 1.0
    assert res.decision_variables["relaxed_row_count"] == 1.0
    assert res.decision_variables["baseline_feasible"] == 0.0
    assert res.decision_variables["uplift_negative_allowed"] == 1.0
    rel = res.relaxation_report.relaxations[0]
    assert rel.constraint_name == "min_gross_margin_ratio"
    assert rel.required_relaxation == pytest.approx(0.95 - 0.527691, abs=1e-4)
    assert res.optimal_objective > 0.0
