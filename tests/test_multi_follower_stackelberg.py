"""Tests for Normal-Form (Pure/Mixed Nash), Exact LP Minimax & Multi-Follower Stackelberg."""

from __future__ import annotations

import json
import time
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient

from apps.api.main import create_app
from apps.api.or_bridge import compute_or_signature
from core.contracts.common import Currency
from core.contracts.game_theory import MultiFollowerStackelbergRequest
from core.game_theory import (
    FOLLOWER_ROLES,
    LEADER_POLICIES,
    MultiFollowerStackelbergCoordinator,
    NormalFormGame,
    solve_minimax_lp,
    solve_multi_follower_stackelberg,
)
from core.orchestrator.factory import build_offline_orchestrator

# ---------------------------------------------------------------------------
# 1. Normal-Form Games (Pure & Mixed Nash Equilibrium)
# ---------------------------------------------------------------------------


def test_normal_form_prisoners_dilemma_unique_pure_nash() -> None:
    # Classic Prisoner's Dilemma: (C, C)->(-1,-1), (C, D)->(-3,0), (D, C)->(0,-3), (D, D)->(-2,-2)
    u1 = np.array([[-1.0, -3.0], [0.0, -2.0]])
    u2 = np.array([[-1.0, 0.0], [-3.0, -2.0]])
    game = NormalFormGame(
        players=("p1", "p2"),
        actions=(("C", "D"), ("C", "D")),
        payoffs=(u1, u2),
    )
    pure = game.find_pure_nash_equilibria()
    assert len(pure) == 1
    assert pure[0].actions == ("D", "D")
    assert pure[0].payoffs == (-2.0, -2.0)


def test_normal_form_matching_pennies_exact_mixed_nash() -> None:
    # Matching Pennies has 0 Pure NE and a unique Mixed NE at (0.5, 0.5) for both players
    u1 = np.array([[1.0, -1.0], [-1.0, 1.0]])
    u2 = -u1
    game = NormalFormGame(
        players=("matcher", "mismatcher"),
        actions=(("H", "T"), ("H", "T")),
        payoffs=(u1, u2),
    )
    assert game.find_pure_nash_equilibria() == []
    mixed = game.find_mixed_nash_equilibrium()
    assert mixed.is_pure is False
    assert mixed.max_regret_epsilon <= 1e-6
    assert mixed.probabilities[0]["H"] == pytest.approx(0.5, abs=1e-4)
    assert mixed.probabilities[1]["H"] == pytest.approx(0.5, abs=1e-4)
    assert mixed.expected_payoffs == pytest.approx((0.0, 0.0), abs=1e-4)


# ---------------------------------------------------------------------------
# 2. Exact LP Minimax Solver
# ---------------------------------------------------------------------------


def test_minimax_lp_matches_matching_pennies_and_saddle_point() -> None:
    # Matching Pennies zero-sum: pure maximin = -1, mixed minimax = 0 with (0.5, 0.5)
    mp = solve_minimax_lp(
        strategies=("H", "T"),
        market_states=("H", "T"),
        payoff_matrix=[[1.0, -1.0], [-1.0, 1.0]],
    )
    assert mp.pure_security_value == pytest.approx(-1.0, abs=1e-5)
    assert mp.mixed_security_value == pytest.approx(0.0, abs=1e-5)
    assert mp.mixed_strategy["H"] == pytest.approx(0.5, abs=1e-4)
    assert mp.adversary_mixed_strategy["H"] == pytest.approx(0.5, abs=1e-4)

    # Saddle-point matrix: row 0 guarantees 4, row 1 guarantees 1 -> pure == mixed == 4
    saddle = solve_minimax_lp(
        strategies=("safe", "risky"),
        market_states=("calm", "crash"),
        payoff_matrix=[[5.0, 4.0], [10.0, 1.0]],
    )
    assert saddle.pure_strategy == "safe"
    assert saddle.pure_security_value == pytest.approx(4.0, abs=1e-5)
    assert saddle.mixed_security_value == pytest.approx(4.0, abs=1e-5)


# ---------------------------------------------------------------------------
# 3. Single-Leader, Multi-Follower Stackelberg + Backward Induction
# ---------------------------------------------------------------------------


def _base_coord_req(**overrides: Any) -> MultiFollowerStackelbergRequest:
    data: dict[str, Any] = {
        "business_id": "biz_mfs_1",
        "currency": Currency.EGP,
        "avg_order_value": 950.0,
        "unit_cost": 400.0,
        "monthly_orders": 260.0,
        "monthly_ad_budget": 20000.0,
        "cod_return_rate": 0.22,
        "return_shipping_loss": 45.0,
        "fixed_monthly_costs": 15000.0,
        "available_working_capital": 135000.0,
        "competitor_price": 850.0,
    }
    data.update(overrides)
    return MultiFollowerStackelbergRequest(**data)


def test_multi_follower_stackelberg_backward_induction_invariants() -> None:
    req = _base_coord_req()
    res = MultiFollowerStackelbergCoordinator().solve(req)

    assert res.leader_role == "supervisor"
    assert res.critic_role == "critic"
    assert res.follower_roles == list(FOLLOWER_ROLES)
    assert len(res.follower_responses) == 4
    assert len(res.backward_induction_tree) == len(LEADER_POLICIES)

    # Backward Induction optimality: chosen Leader policy MUST maximize leader_payoff
    best_branch = max(res.backward_induction_tree, key=lambda b: b.leader_payoff)
    assert res.optimal_leader_policy == best_branch.leader_policy
    assert res.optimal_leader_payoff == pytest.approx(best_branch.leader_payoff, abs=1e-4)

    # Every branch must have verified small Nash regret epsilon
    for branch in res.backward_induction_tree:
        assert branch.nash_max_regret_epsilon <= 1e-3
        assert len(branch.followers) == 4

    # Minimax LP theorem: mixed security value >= pure security value >= selected worst-case
    mm = res.minimax_audit
    assert mm.mixed_minimax_security_value >= mm.pure_minimax_security_value - 1e-4
    assert mm.pure_minimax_security_value >= mm.selected_policy_worst_case_profit - 1e-4
    assert sum(mm.mixed_minimax_policy_weights.values()) == pytest.approx(1.0, abs=1e-4)

    # Verified number pool contains key coordination & minimax numbers
    pool = res.verified_number_pool()
    assert pool["game:coord_coordinated_profit"] == pytest.approx(res.coordinated_monthly_profit)
    assert pool["game:coord_minimax_worst_case"] == pytest.approx(
        mm.selected_policy_worst_case_profit
    )


def test_multi_follower_stackelberg_adapts_to_cash_crunch_vs_healthy_growth() -> None:
    # Regime A: Severe COD returns + tight working capital -> cash guard & COD fix dominate
    crunch_req = _base_coord_req(
        cod_return_rate=0.30,
        available_working_capital=110000.0,
        monthly_fulfilment_capacity=270.0,
        or_binding_constraints=["working_capital_limit", "monthly_fulfilment_capacity_orders"],
    )
    crunch_res = solve_multi_follower_stackelberg(crunch_req)
    crunch_actions = {f.agent_role: f.chosen_action for f in crunch_res.follower_responses}
    assert crunch_actions["data_analyst"] == "strict_cash_guard"
    assert crunch_actions["research_playbook"] == "fix_cod_bottleneck"
    assert crunch_res.optimal_leader_policy != "aggressive_growth"

    # Regime B: Healthy low COD, abundant working capital, no rival undercut -> growth unlocked
    healthy_req = _base_coord_req(
        cod_return_rate=0.05,
        available_working_capital=500000.0,
        monthly_fulfilment_capacity=1000.0,
        competitor_price=1050.0,
        or_binding_constraints=[],
    )
    healthy_res = solve_multi_follower_stackelberg(healthy_req)
    healthy_actions = {f.agent_role: f.chosen_action for f in healthy_res.follower_responses}
    assert healthy_actions["research_playbook"] == "scale_acquisition_playbooks"
    assert healthy_actions["competitor_strategist"] == "hold_premium_price"
    assert healthy_res.optimal_leader_policy in {"aggressive_growth", "balanced_scale"}


def test_api_multi_follower_stackelberg_endpoint_and_capabilities() -> None:
    token = "mfs-test-token"
    secret = "mfs-test-hmac-secret-at-least-32-chars"
    app = create_app(
        orchestrator=build_offline_orchestrator(),
        service_token=token,
        hmac_secret=secret,
    )
    client = TestClient(app)

    health = client.get("/health").json()
    assert "multi_follower_stackelberg" in health["gameTheoryModels"]

    payload = _base_coord_req().model_dump(mode="json")
    raw = json.dumps(payload).encode("utf-8")
    ts = str(int(time.time()))
    sig = compute_or_signature(timestamp=ts, raw_body=raw, secret=secret)
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {token}",
        "X-Timestamp": ts,
        "X-Signature": sig,
    }
    resp = client.post(
        "/v1/game-theory/multi-follower-stackelberg",
        content=raw,
        headers=headers,
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["model"] == "multi_follower_stackelberg"
    assert body["leader_role"] == "supervisor"
    assert len(body["follower_responses"]) == 4
    assert len(body["backward_induction_tree"]) == 4
    assert "minimax_audit" in body
