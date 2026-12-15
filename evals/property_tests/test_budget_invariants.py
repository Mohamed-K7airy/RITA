"""Randomized & Hypothesis Mathematical Invariant Tests for `BudgetAllocationSolver`.

Owners: يوسف مصطفى + سمعان
Verifies mathematical invariants across 200+ randomized problem instances:
  1. Feasibility: every hard constraint (budget, working capital, fulfilment, channel bounds) holds.
  2. Optimality / Dominance: optimal net profit >= any feasible baseline allocation.
  3. Exact concave response consistency (zero segment-order inversion).
  4. Non-binding constraints have shadow_price == 0.
  5. Wall-clock solve latency < 100ms.
"""

from __future__ import annotations

import random

import pytest

from core.contracts import (
    BudgetAllocationRequest,
    ChannelSpec,
    Currency,
    OptimizationStatus,
    ResponseSegment,
)
from core.optimization import BudgetAllocationSolver


def _generate_random_instance(rng: random.Random, idx: int) -> BudgetAllocationRequest:
    n_channels = rng.randint(1, 5)
    channels: list[ChannelSpec] = []
    min_sum = 0.0

    for c in range(n_channels):
        max_spend = round(rng.uniform(300.0, 3000.0), 2)
        min_spend = round(rng.uniform(0.0, max_spend * 0.25), 2)
        min_sum += min_spend
        cur_spend = round(rng.uniform(min_spend, max_spend), 2)

        # Generate strictly concave 3-segment response curve
        r1 = rng.uniform(0.03, 0.20)
        r2 = r1 * rng.uniform(0.45, 0.95)
        r3 = r2 * rng.uniform(0.30, 0.95)
        w1 = max_spend * 0.35
        w2 = max_spend * 0.35
        w3 = max_spend - w1 - w2

        channels.append(
            ChannelSpec(
                channel_id=f"ch_{c}",
                current_spend=cur_spend,
                min_spend=min_spend,
                max_spend=max_spend,
                net_margin_per_order=round(rng.uniform(-5.0, 45.0), 2),
                working_capital_per_order=round(rng.uniform(0.0, 30.0), 2),
                response_segments=[
                    ResponseSegment(max_spend=w1, marginal_orders_per_currency=r1),
                    ResponseSegment(max_spend=w2, marginal_orders_per_currency=r2),
                    ResponseSegment(max_spend=w3, marginal_orders_per_currency=r3),
                ],
            )
        )

    total_budget = round(min_sum + rng.uniform(200.0, 4000.0), 2)
    wc_limit = round(total_budget * rng.uniform(1.8, 5.0), 2) if rng.random() < 0.6 else None
    cap_limit = round(rng.uniform(80.0, 600.0), 2) if rng.random() < 0.6 else None

    # Ensure current_spend respects total_budget for baseline feasibility checks when applicable
    cur_total = sum(ch.current_spend for ch in channels)
    if cur_total > total_budget:
        scale = (total_budget - min_sum) / max(cur_total - min_sum, 1e-6)
        channels = [
            ch.model_copy(
                update={
                    "current_spend": round(
                        ch.min_spend + max(0.0, ch.current_spend - ch.min_spend) * max(0.0, scale),
                        2,
                    )
                }
            )
            for ch in channels
        ]

    return BudgetAllocationRequest(
        business_id=f"prop_{idx}",
        currency=Currency.USD,
        total_budget_max=total_budget,
        fixed_monthly_costs=round(rng.uniform(0.0, 1000.0), 2),
        working_capital_limit=wc_limit,
        monthly_fulfilment_capacity_orders=cap_limit,
        channels=channels,
    )


def _is_baseline_feasible(req: BudgetAllocationRequest) -> bool:
    spend_sum = sum(c.current_spend for c in req.channels)
    if spend_sum > req.total_budget_max + 1e-6:
        return False
    orders_sum = sum(c.expected_orders_at_spend(c.current_spend) for c in req.channels)
    if (
        req.monthly_fulfilment_capacity_orders is not None
        and orders_sum > req.monthly_fulfilment_capacity_orders + 1e-6
    ):
        return False
    wc_sum = sum(
        c.current_spend + c.working_capital_per_order * c.expected_orders_at_spend(c.current_spend)
        for c in req.channels
    )
    return not (
        req.working_capital_limit is not None and wc_sum > req.working_capital_limit + 1e-6
    )


def test_budget_allocation_200_seeded_property_invariants() -> None:
    """Stress-tests 200 deterministic random instances across all OR mathematical invariants."""
    rng = random.Random(20261208)
    solver = BudgetAllocationSolver()

    optimal_count = 0
    relaxed_count = 0

    for idx in range(200):
        req = _generate_random_instance(rng, idx)
        res = solver.solve(req)

        # Invariant 1: Never crashes, never returns ERROR, solves under 100ms
        assert res.status in {OptimizationStatus.OPTIMAL, OptimizationStatus.INFEASIBLE_RELAXED}
        assert res.solve_time_ms < 100.0

        if res.status == OptimizationStatus.OPTIMAL:
            optimal_count += 1
            ch_map = {c.channel_id: c for c in req.channels}

            # Invariant 2: Every hard constraint satisfied within tolerance
            total_spend = sum(a.optimal_spend for a in res.allocations)
            assert total_spend <= req.total_budget_max + 0.05

            total_orders = 0.0
            total_wc = 0.0
            recomputed_profit = -req.fixed_monthly_costs

            for a in res.allocations:
                ch = ch_map[a.channel_id]
                assert a.optimal_spend >= ch.min_spend - 0.02
                assert a.optimal_spend <= ch.max_spend + 0.02

                # Invariant 3: Exact curve evaluation consistency
                exact_orders = ch.expected_orders_at_spend(a.optimal_spend)
                assert a.expected_orders_optimal == pytest.approx(exact_orders, abs=0.05)

                total_orders += exact_orders
                total_wc += a.optimal_spend + ch.working_capital_per_order * exact_orders
                recomputed_profit += ch.net_margin_per_order * exact_orders - a.optimal_spend

            if req.monthly_fulfilment_capacity_orders is not None:
                assert total_orders <= req.monthly_fulfilment_capacity_orders + 0.1
            if req.working_capital_limit is not None:
                assert total_wc <= req.working_capital_limit + 0.5

            # Objective matches recomputed concave curve profit
            assert res.optimal_objective == pytest.approx(recomputed_profit, abs=0.5)

            # Invariant 4: Optimal profit >= feasible baseline profit
            if _is_baseline_feasible(req):
                assert res.optimal_objective >= res.baseline_objective - 0.1

            # Invariant 5: Strictly non-binding constraints have shadow_price == 0
            for sp in res.shadow_prices:
                if sp.slack > 1e-2:
                    assert sp.dual_value == pytest.approx(0.0, abs=1e-4)
        else:
            relaxed_count += 1
            assert res.relaxation_report is not None
            assert len(res.relaxation_report.relaxations) >= 1

    assert optimal_count > 100
    assert optimal_count + relaxed_count == 200


def test_budget_verified_plan_and_sensitivity_fields() -> None:
    rng = random.Random(20261215)
    solver = BudgetAllocationSolver()
    optimal_checked = 0

    for idx in range(80):
        req = _generate_random_instance(rng, idx)
        res = solver.solve(req)
        dv = res.decision_variables

        assert dv["plan_verified"] == 1.0
        assert dv["plan_max_violation"] <= 1e-4
        assert dv["solve_measured_ms"] <= req.time_limit_ms
        assert dv["sensitivity_measured_rows"] == float(len(res.shadow_prices))
        assert dv["sensitivity_unmeasured_rows"] == 0.0
        assert dv["sensitivity_available"] == 1.0
        assert dv["sensitivity_time_ms"] >= 0.0
        assert dv["solver_status_code"] >= 0.0
        assert dv["relaxed_row_count"] == float(
            len(res.relaxation_report.relaxations) if res.relaxation_report else 0
        )

        for sp in res.shadow_prices:
            assert sp.unit_description.en.startswith(
                ("Measured exact LP dual", "Inactive constraint")
            )

        if res.status == OptimizationStatus.OPTIMAL:
            optimal_checked += 1
            if dv["baseline_feasible"] == 1.0:
                assert dv["optimal_uplift_verified"] == 1.0
                assert dv["uplift_negative_allowed"] == 0.0
                assert res.optimal_objective >= res.baseline_objective - 1e-6
            else:
                assert dv["uplift_negative_allowed"] == 1.0

    assert optimal_checked > 0


def test_budget_monotonic_in_total_budget_hypothesis() -> None:
    hypothesis = pytest.importorskip("hypothesis")
    given = hypothesis.given
    st = hypothesis.strategies

    solver = BudgetAllocationSolver()
    channels = [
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
        ),
        ChannelSpec(
            channel_id="social",
            current_spend=100.0,
            min_spend=0.0,
            max_spend=1500.0,
            net_margin_per_order=15.0,
            response_segments=[
                ResponseSegment(max_spend=1500.0, marginal_orders_per_currency=0.06),
            ],
        ),
    ]

    @hypothesis.settings(max_examples=25, deadline=None, derandomize=True)
    @given(
        budget=st.floats(min_value=100.0, max_value=3000.0),
        extra=st.floats(min_value=0.0, max_value=1000.0),
    )
    def _property(budget: float, extra: float) -> None:
        base = solver.solve(
            BudgetAllocationRequest(
                business_id="hyp_budget",
                currency=Currency.USD,
                total_budget_max=budget,
                channels=channels,
            )
        )
        wider = solver.solve(
            BudgetAllocationRequest(
                business_id="hyp_budget_wider",
                currency=Currency.USD,
                total_budget_max=budget + extra,
                channels=channels,
            )
        )

        assert base.status == OptimizationStatus.OPTIMAL
        assert wider.status == OptimizationStatus.OPTIMAL
        assert wider.optimal_objective >= base.optimal_objective - 1e-6
        assert wider.decision_variables["plan_verified"] == 1.0

    _property()


def test_budget_elastic_target_relaxation_is_verified_hypothesis() -> None:
    hypothesis = pytest.importorskip("hypothesis")
    given = hypothesis.given
    st = hypothesis.strategies

    solver = BudgetAllocationSolver()
    channels = [
        ChannelSpec(
            channel_id="search",
            max_spend=2000.0,
            net_margin_per_order=20.0,
            response_segments=[
                ResponseSegment(max_spend=1000.0, marginal_orders_per_currency=0.08),
                ResponseSegment(max_spend=1000.0, marginal_orders_per_currency=0.04),
            ],
        ),
        ChannelSpec(
            channel_id="social",
            max_spend=1500.0,
            net_margin_per_order=15.0,
            response_segments=[
                ResponseSegment(max_spend=1500.0, marginal_orders_per_currency=0.06),
            ],
        ),
    ]

    @hypothesis.settings(max_examples=15, deadline=None, derandomize=True)
    @given(
        target=st.floats(min_value=5000.0, max_value=20000.0),
        budget=st.floats(min_value=50.0, max_value=200.0),
    )
    def _property(target: float, budget: float) -> None:
        res = solver.solve(
            BudgetAllocationRequest(
                business_id="hyp_budget_elastic",
                currency=Currency.USD,
                total_budget_max=budget,
                channels=channels,
                target_min_net_profit=target,
            )
        )

        assert res.status == OptimizationStatus.INFEASIBLE_RELAXED
        assert res.decision_variables["plan_verified"] == 1.0
        assert res.decision_variables["relaxed_row_count"] >= 1.0
        assert res.relaxation_report is not None
        relaxed_rows = {row.constraint_name for row in res.relaxation_report.relaxations}
        assert "target_min_net_profit" in relaxed_rows
        target_row = next(
            row
            for row in res.relaxation_report.relaxations
            if row.constraint_name == "target_min_net_profit"
        )
        assert target_row.required_relaxation > 0.0

    _property()
