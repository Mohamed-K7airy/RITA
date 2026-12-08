"""Comprehensive mathematical unit tests for `core/optimization` (BudgetAllocationSolver)."""

from __future__ import annotations

import pytest

from core.contracts import (
    BudgetAllocationRequest,
    ChannelSpec,
    Currency,
    OptimizationModelName,
    OptimizationStatus,
    ResponseSegment,
)
from core.optimization import (
    BudgetAllocationSolver,
    OptimizationRegistry,
    estimate_milp_marginal_value,
)


def _sample_channels() -> list[ChannelSpec]:
    return [
        ChannelSpec(
            channel_id="meta_prospecting",
            current_spend=2000.0,
            min_spend=300.0,
            max_spend=2500.0,
            net_margin_per_order=25.0,
            working_capital_per_order=20.0,
            response_segments=[
                ResponseSegment(max_spend=800.0, marginal_orders_per_currency=0.08),
                ResponseSegment(max_spend=900.0, marginal_orders_per_currency=0.055),
                ResponseSegment(max_spend=800.0, marginal_orders_per_currency=0.03),
            ],
        ),
        ChannelSpec(
            channel_id="meta_retargeting",
            current_spend=600.0,
            min_spend=0.0,
            max_spend=1500.0,
            net_margin_per_order=25.0,
            working_capital_per_order=20.0,
            response_segments=[
                ResponseSegment(max_spend=600.0, marginal_orders_per_currency=0.14),
                ResponseSegment(max_spend=500.0, marginal_orders_per_currency=0.10),
                ResponseSegment(max_spend=400.0, marginal_orders_per_currency=0.06),
            ],
        ),
        ChannelSpec(
            channel_id="whatsapp_reactivation",
            current_spend=400.0,
            min_spend=0.0,
            max_spend=800.0,
            net_margin_per_order=25.0,
            working_capital_per_order=20.0,
            response_segments=[
                ResponseSegment(max_spend=400.0, marginal_orders_per_currency=0.18),
                ResponseSegment(max_spend=400.0, marginal_orders_per_currency=0.11),
            ],
        ),
    ]


def test_budget_allocation_improves_over_baseline_and_solves_under_100ms() -> None:
    solver = BudgetAllocationSolver()
    req = BudgetAllocationRequest(
        business_id="biz_opt_1",
        currency=Currency.USD,
        total_budget_max=3000.0,
        fixed_monthly_costs=500.0,
        channels=_sample_channels(),
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.OPTIMAL
    assert res.solve_time_ms < 100.0
    assert res.optimal_objective > res.baseline_objective
    assert res.objective_uplift > 0.0
    assert sum(a.optimal_spend for a in res.allocations) <= req.total_budget_max + 1e-4

    # High-return retargeting & WhatsApp should receive strictly more budget than current
    alloc_map = {a.channel_id: a for a in res.allocations}
    assert alloc_map["meta_retargeting"].optimal_spend > alloc_map["meta_retargeting"].current_spend
    assert (
        alloc_map["whatsapp_reactivation"].optimal_spend
        > alloc_map["whatsapp_reactivation"].current_spend
    )


def test_fulfilment_capacity_shadow_price_matches_finite_difference() -> None:
    solver = BudgetAllocationSolver()
    base_cap = 220.0
    req = BudgetAllocationRequest(
        business_id="biz_cap",
        currency=Currency.USD,
        total_budget_max=3000.0,
        monthly_fulfilment_capacity_orders=base_cap,
        channels=_sample_channels(),
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.OPTIMAL
    assert "monthly_fulfilment_capacity_orders" in res.binding_constraints

    # Budget should NOT be binding when fulfilment is the tight bottleneck
    sp_map = {sp.constraint_name: sp for sp in res.shadow_prices}
    assert sp_map["total_budget_max"].dual_value == pytest.approx(0.0, abs=1e-5)
    cap_dual = sp_map["monthly_fulfilment_capacity_orders"].dual_value
    assert cap_dual > 0.0

    # Exact LP duality verification: +1 order of capacity increases profit by exact dual value
    req_plus_1 = req.model_copy(update={"monthly_fulfilment_capacity_orders": base_cap + 1.0})
    res_plus_1 = solver.solve(req_plus_1)
    empirical_marginal = res_plus_1.optimal_objective - res.optimal_objective
    assert empirical_marginal == pytest.approx(cap_dual, abs=0.05)


def test_working_capital_shadow_price_matches_finite_difference() -> None:
    solver = BudgetAllocationSolver()
    base_wc = 4200.0
    req = BudgetAllocationRequest(
        business_id="biz_wc",
        currency=Currency.USD,
        total_budget_max=3000.0,
        working_capital_limit=base_wc,
        channels=_sample_channels(),
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.OPTIMAL
    assert "working_capital_limit" in res.binding_constraints
    sp_map = {sp.constraint_name: sp for sp in res.shadow_prices}
    wc_dual = sp_map["working_capital_limit"].dual_value
    assert wc_dual > 0.0

    # Perturb working capital by +10 USD and verify linear marginal uplift
    delta = 10.0
    res_plus = solver.solve(req.model_copy(update={"working_capital_limit": base_wc + delta}))
    empirical_per_unit = (res_plus.optimal_objective - res.optimal_objective) / delta
    assert empirical_per_unit == pytest.approx(wc_dual, abs=0.02)


def test_min_spend_prefix_lock_prevents_segment_inversion_under_tight_capacity() -> None:
    """Proves prefix-locking `min_spend` prevents LP from choosing low-order trailing segments."""
    solver = BudgetAllocationSolver()
    ch_forced = ChannelSpec(
        channel_id="forced_brand",
        current_spend=500.0,
        min_spend=500.0,
        max_spend=1000.0,
        net_margin_per_order=10.0,
        response_segments=[
            ResponseSegment(max_spend=500.0, marginal_orders_per_currency=0.10),  # 50 orders
            ResponseSegment(max_spend=500.0, marginal_orders_per_currency=0.01),  # 5 orders
        ],
    )
    ch_star = ChannelSpec(
        channel_id="star_channel",
        current_spend=500.0,
        min_spend=0.0,
        max_spend=1000.0,
        net_margin_per_order=40.0,
        response_segments=[
            ResponseSegment(max_spend=1000.0, marginal_orders_per_currency=0.10),
        ],
    )
    req = BudgetAllocationRequest(
        business_id="biz_prefix",
        total_budget_max=1500.0,
        monthly_fulfilment_capacity_orders=70.0,
        channels=[ch_forced, ch_star],
    )
    res = solver.solve(req)
    assert res.status == OptimizationStatus.OPTIMAL
    alloc_map = {a.channel_id: a for a in res.allocations}
    # Forced channel MUST occupy its first 500 bracket -> exactly 50 orders (not 5!)
    assert alloc_map["forced_brand"].optimal_spend == pytest.approx(500.0, abs=1e-4)
    assert alloc_map["forced_brand"].expected_orders_optimal == pytest.approx(50.0, abs=1e-4)
    # Remaining 20 orders of fulfilment capacity go to star_channel (200 spend)
    assert alloc_map["star_channel"].expected_orders_optimal == pytest.approx(20.0, abs=1e-4)
    assert alloc_map["star_channel"].optimal_spend == pytest.approx(200.0, abs=1e-4)


def test_unreachable_profit_target_triggers_elastic_relaxation() -> None:
    solver = BudgetAllocationSolver()
    req = BudgetAllocationRequest(
        business_id="biz_target",
        currency=Currency.USD,
        total_budget_max=1500.0,
        monthly_fulfilment_capacity_orders=140.0,
        target_min_net_profit=4000.0,  # Impossible under $1500 budget & 140 cap
        channels=_sample_channels(),
    )
    res = solver.solve(req)

    assert res.status == OptimizationStatus.INFEASIBLE_RELAXED
    assert res.relaxation_report is not None
    assert res.relaxation_report.target_requested == 4000.0
    assert res.relaxation_report.best_achievable_without_relaxation is not None
    assert res.relaxation_report.best_achievable_without_relaxation < 4000.0
    assert len(res.relaxation_report.relaxations) >= 1

    # Returned allocations MUST still respect the real hard limits today!
    assert sum(a.optimal_spend for a in res.allocations) <= req.total_budget_max + 1e-3
    assert (
        sum(a.expected_orders_optimal for a in res.allocations)
        <= req.monthly_fulfilment_capacity_orders + 1e-2
    )

    # Applying the suggested resource relaxations (if no profit shortfall) achieves the target!
    rel_map = {r.constraint_name: r.suggested_new_limit for r in res.relaxation_report.relaxations}
    if "target_min_net_profit" not in rel_map:
        relaxed_req = req.model_copy(
            update={
                "total_budget_max": rel_map.get("total_budget_max", req.total_budget_max) + 1.0,
                "monthly_fulfilment_capacity_orders": (
                    rel_map.get(
                        "monthly_fulfilment_capacity_orders",
                        req.monthly_fulfilment_capacity_orders,
                    )
                    + 1.0
                ),
            }
        )
        verify_res = solver.solve(relaxed_req)
        assert verify_res.status == OptimizationStatus.OPTIMAL
        assert verify_res.optimal_objective >= 4000.0 - 1.0


def test_structural_infeasibility_min_spend_exceeds_budget() -> None:
    solver = BudgetAllocationSolver()
    channels = _sample_channels()
    channels[0] = channels[0].model_copy(update={"min_spend": 1200.0})
    channels[1] = channels[1].model_copy(update={"min_spend": 600.0})
    req = BudgetAllocationRequest(
        business_id="biz_conflict",
        total_budget_max=1000.0,  # < 1200 + 600 = 1800
        channels=channels,
    )
    res = solver.solve(req)
    assert res.status == OptimizationStatus.INFEASIBLE_RELAXED
    assert res.relaxation_report is not None
    budget_rel = next(
        r for r in res.relaxation_report.relaxations if r.constraint_name == "total_budget_max"
    )
    assert budget_rel.required_relaxation == pytest.approx(800.0, abs=0.1)


def test_unprofitable_channel_receives_zero_spend() -> None:
    solver = BudgetAllocationSolver()
    bad_ch = ChannelSpec(
        channel_id="bleeding_ads",
        current_spend=1000.0,
        min_spend=0.0,
        max_spend=1500.0,
        net_margin_per_order=5.0,  # margin * rate = 5 * 0.05 = 0.25 < 1.0 (loses $0.75 per $1)
        response_segments=[ResponseSegment(max_spend=1500.0, marginal_orders_per_currency=0.05)],
    )
    req = BudgetAllocationRequest(
        business_id="biz_bad",
        total_budget_max=1500.0,
        channels=[bad_ch],
    )
    res = solver.solve(req)
    assert res.status == OptimizationStatus.OPTIMAL
    assert res.allocations[0].optimal_spend == pytest.approx(0.0, abs=1e-6)
    assert res.optimal_objective > res.baseline_objective


def test_registry_and_milp_marginal_helper() -> None:
    reg = OptimizationRegistry()
    req = BudgetAllocationRequest(
        business_id="biz_reg",
        total_budget_max=2000.0,
        channels=_sample_channels(),
    )
    res = reg.solve(OptimizationModelName.BUDGET_ALLOCATION, req)
    assert res.status == OptimizationStatus.OPTIMAL

    # MILP marginal sensitivity helper sanity check
    mv = estimate_milp_marginal_value(
        base_objective=1000.0,
        solve_perturbed=lambda d: 1000.0 + 4.5 * d,
        delta=10.0,
    )
    assert mv == pytest.approx(4.5)
