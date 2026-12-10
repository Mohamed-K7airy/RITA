from __future__ import annotations

import random
from typing import Any

import pytest

from core.contracts import (
    Currency,
    OptimizationStatus,
    PricingCandidateOffer,
    PricingProductMixRequest,
)
from core.optimization import PricingProductMixSolver

_INSTANCES = 150


def _unit_economics(offer: PricingCandidateOffer) -> tuple[float, float]:
    net = offer.selling_price * (1.0 - offer.expected_return_rate)
    return net, net - offer.unit_cost


def _generate_random_instance(rng: random.Random, idx: int) -> PricingProductMixRequest:
    n_skus = rng.randint(1, 4)
    offers: list[PricingCandidateOffer] = []
    inventory: dict[str, int] = {}

    for s in range(n_skus):
        sku = f"SKU_{s}"
        n_tiers = rng.randint(1, 3)
        for t in range(n_tiers):
            price = round(rng.uniform(60.0, 800.0), 2)
            offers.append(
                PricingCandidateOffer(
                    offer_id=f"{sku}_t{t}",
                    sku_id=sku,
                    selling_price=price,
                    unit_cost=round(price * rng.uniform(0.30, 0.95), 2),
                    expected_return_rate=round(rng.uniform(0.0, 0.35), 3),
                    expected_monthly_demand=round(rng.uniform(0.0, 800.0), 2),
                    is_current_offer=(t == 0),
                )
            )
        if rng.random() < 0.7:
            inventory[sku] = rng.randint(0, 900)

    return PricingProductMixRequest(
        business_id=f"prop_pricing_{idx}",
        currency=Currency.EGP,
        min_gross_margin_ratio=round(rng.uniform(0.0, 0.6), 3),
        inventory_limits_by_sku=inventory,
        candidate_offers=offers,
    )


def _baseline_plan(request: PricingProductMixRequest) -> tuple[float, float, bool]:
    volumes = {offer.offer_id: 0.0 for offer in request.candidate_offers}
    for sku in {offer.sku_id for offer in request.candidate_offers}:
        current = [
            offer
            for offer in request.candidate_offers
            if offer.sku_id == sku and offer.is_current_offer
        ]
        if not current:
            continue
        best = max(current, key=lambda o: (_unit_economics(o)[1], o.offer_id))
        units = best.expected_monthly_demand
        limit = request.inventory_limits_by_sku.get(sku)
        if limit is not None:
            units = min(units, max(0.0, float(limit)))
        volumes[best.offer_id] = units

    contribution = sum(
        _unit_economics(o)[1] * volumes[o.offer_id] for o in request.candidate_offers
    )
    net_revenue = sum(_unit_economics(o)[0] * volumes[o.offer_id] for o in request.candidate_offers)
    ratio_ok = contribution >= request.min_gross_margin_ratio * net_revenue - 1e-9
    return contribution, net_revenue, ratio_ok


def _assert_plan_feasible(request: PricingProductMixRequest, res: Any) -> None:
    dv = res.decision_variables
    offer_map = {offer.offer_id: offer for offer in request.candidate_offers}

    units_by_sku: dict[str, float] = {}
    for offer in request.candidate_offers:
        units = dv[f"units:{offer.offer_id}"]
        assert units >= 0.0
        assert units <= offer.expected_monthly_demand + 1e-6
        units_by_sku[offer.sku_id] = units_by_sku.get(offer.sku_id, 0.0) + units

    for sku, total in units_by_sku.items():
        limit = request.inventory_limits_by_sku.get(sku)
        if limit is not None:
            assert total <= float(limit) + 1e-6

    for sku in {offer.sku_id for offer in request.candidate_offers}:
        active = sum(
            1.0
            for offer in request.candidate_offers
            if offer.sku_id == sku and dv[f"active:{offer.offer_id}"] > 0.0
        )
        assert active <= 1.0

    contribution = sum(
        _unit_economics(offer_map[offer.offer_id])[1] * dv[f"units:{offer.offer_id}"]
        for offer in request.candidate_offers
    )
    net_revenue = sum(
        _unit_economics(o)[0] * dv[f"units:{o.offer_id}"] for o in request.candidate_offers
    )
    assert res.optimal_objective == pytest.approx(contribution, abs=1.0)
    if net_revenue > 1e-9:
        assert contribution / net_revenue >= request.min_gross_margin_ratio - 1e-6


def test_pricing_150_seeded_property_invariants() -> None:
    rng = random.Random(20261209)
    solver = PricingProductMixSolver()
    optimal_count = 0
    relaxed_count = 0

    for idx in range(_INSTANCES):
        request = _generate_random_instance(rng, idx)
        res = solver.solve(request)

        assert res.status in {OptimizationStatus.OPTIMAL, OptimizationStatus.INFEASIBLE_RELAXED}
        assert res.solve_time_ms < 2000.0

        if res.status == OptimizationStatus.OPTIMAL:
            optimal_count += 1
            _assert_plan_feasible(request, res)

            _, _, baseline_ok = _baseline_plan(request)
            if baseline_ok:
                assert res.optimal_objective >= res.baseline_objective - 0.5

            limited = [sku for sku in request.inventory_limits_by_sku if any(
                o.sku_id == sku for o in request.candidate_offers
            )]
            if limited:
                sku = limited[0]
                bumped = dict(request.inventory_limits_by_sku)
                bumped[sku] = bumped[sku] + 5
                more_stock = solver.solve(
                    request.model_copy(update={"inventory_limits_by_sku": bumped})
                )
                if more_stock.status == OptimizationStatus.OPTIMAL:
                    assert more_stock.optimal_objective >= res.optimal_objective - 0.5

            if request.min_gross_margin_ratio > 0.05:
                lower_floor = solver.solve(
                    request.model_copy(
                        update={"min_gross_margin_ratio": request.min_gross_margin_ratio - 0.05}
                    )
                )
                if lower_floor.status == OptimizationStatus.OPTIMAL:
                    assert lower_floor.optimal_objective >= res.optimal_objective - 0.5
        else:
            relaxed_count += 1
            assert res.relaxation_report is not None
            assert res.relaxation_report.reason.en
            assert res.relaxation_report.reason.ar
            assert res.relaxation_report.relaxations

    assert optimal_count + relaxed_count == _INSTANCES
    assert optimal_count > 60


def test_pricing_monotonic_in_inventory_limit_hypothesis() -> None:
    hypothesis = pytest.importorskip("hypothesis")
    given = hypothesis.given
    st = hypothesis.strategies

    solver = PricingProductMixSolver()

    @hypothesis.settings(max_examples=20, deadline=None, derandomize=True)
    @given(
        limit=st.integers(min_value=0, max_value=600),
        extra=st.integers(min_value=0, max_value=200),
    )
    def _property(limit: int, extra: int) -> None:
        request = PricingProductMixRequest(
            business_id="hyp_pricing",
            currency=Currency.EGP,
            min_gross_margin_ratio=0.2,
            inventory_limits_by_sku={"S1": limit},
            candidate_offers=[
                PricingCandidateOffer(
                    offer_id="o1",
                    sku_id="S1",
                    selling_price=100.0,
                    unit_cost=40.0,
                    expected_return_rate=0.0,
                    expected_monthly_demand=1000.0,
                    is_current_offer=True,
                )
            ],
        )
        base = solver.solve(request)
        wider = solver.solve(
            request.model_copy(update={"inventory_limits_by_sku": {"S1": limit + extra}})
        )
        assert base.status == OptimizationStatus.OPTIMAL
        assert wider.status == OptimizationStatus.OPTIMAL
        assert wider.optimal_objective >= base.optimal_objective - 1e-6

    _property()


def test_pricing_verified_plan_invariants() -> None:
    rng = random.Random(20261211)
    solver = PricingProductMixSolver()
    checked = 0

    for idx in range(80):
        request = _generate_random_instance(rng, idx)
        res = solver.solve(request)

        assert res.decision_variables["plan_verified"] == 1.0
        assert res.decision_variables["plan_max_violation"] <= 1e-4
        if res.status not in {
            OptimizationStatus.OPTIMAL,
            OptimizationStatus.INFEASIBLE_RELAXED,
        }:
            continue

        dv = res.decision_variables
        contribution = 0.0
        for offer in request.candidate_offers:
            net, unit_contribution = _unit_economics(offer)
            units = dv[f"units:{offer.offer_id}"]
            assert units >= 0.0
            assert units <= offer.expected_monthly_demand + 1e-6
            contribution += unit_contribution * units
        assert res.optimal_objective == pytest.approx(contribution, abs=1.0)

        for sku in {offer.sku_id for offer in request.candidate_offers}:
            active = sum(
                1.0
                for offer in request.candidate_offers
                if offer.sku_id == sku and dv[f"units:{offer.offer_id}"] > 0.0
            )
            assert active <= 1.0
            limit = request.inventory_limits_by_sku.get(sku)
            if limit is not None:
                total = sum(
                    dv[f"units:{offer.offer_id}"]
                    for offer in request.candidate_offers
                    if offer.sku_id == sku
                )
                assert total <= float(limit) + 1e-6
        checked += 1

    assert checked > 40
