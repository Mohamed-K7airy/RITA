"""Tests for Rita's Deterministic Stackelberg & Bertrand-Nash Game-Theory Engine."""

from __future__ import annotations

import json
import time
from typing import Any

import pytest
from fastapi.testclient import TestClient

from apps.api.main import create_app
from apps.api.or_bridge import compute_or_signature
from core.contracts.common import Currency
from core.contracts.game_theory import (
    CompetitivePricingRequest,
    FirmDemandInput,
)
from core.game_theory import (
    GameTheoryModelError,
    StackelbergPricingSolver,
    solve_competitive_pricing,
)
from core.orchestrator.factory import build_offline_orchestrator


def _sample_request(**overrides: Any) -> CompetitivePricingRequest:
    base: dict[str, Any] = {
        "business_id": "biz_game_1",
        "currency": Currency.EGP,
        "competitor_label": "RivalBrand",
        "leader": FirmDemandInput(
            current_price=950.0,
            unit_cost=400.0,
            current_monthly_units=260.0,
            own_price_elasticity=-1.8,
            cross_price_elasticity=0.6,
        ),
        "follower": FirmDemandInput(
            current_price=900.0,
            unit_cost=420.0,
            current_monthly_units=240.0,
            own_price_elasticity=-1.7,
            cross_price_elasticity=0.55,
        ),
    }
    base.update(overrides)
    return CompetitivePricingRequest(**base)


def test_stackelberg_core_game_theory_invariants() -> None:
    req = _sample_request()
    res = StackelbergPricingSolver().solve(req)

    assert res.nash_converged is True
    assert res.stackelberg.leader.price > req.leader.unit_cost
    assert res.stackelberg.follower.price > req.follower.unit_cost

    # Fundamental Stackelberg economic invariants:
    # 1. Leader beats or matches baseline operating point.
    assert res.stackelberg.leader.profit >= res.baseline.leader.profit - 1e-4
    # 2. First-mover advantage: Stackelberg leader profit >= simultaneous Bertrand-Nash profit.
    assert res.first_mover_advantage >= -1e-4
    assert res.stackelberg.leader.profit >= res.bertrand_nash.leader.profit - 1e-4
    # 3. Value of anticipation: Stackelberg profit >= realised profit of naive (no-reaction) plan.
    assert res.value_of_anticipation >= -1e-4
    assert res.stackelberg.leader.profit >= res.naive_plan.leader.profit - 1e-4

    # Strategic complements: positive reaction slope (follower moves in same direction as leader)
    assert 0.0 < res.follower_reaction_slope < 1.0

    # Sensitivity checks produced for both multipliers (0.75x, 1.25x)
    assert len(res.sensitivity) == 2
    assert res.sensitivity[0].leader_price != res.sensitivity[1].leader_price

    # Verified number pool includes Stackelberg, Nash, Naive, and sensitivity numbers
    pool = res.verified_number_pool()
    assert pool["game:stackelberg_leader_price"] == pytest.approx(res.stackelberg.leader.price)
    assert pool["game:nash_leader_profit"] == pytest.approx(res.bertrand_nash.leader.profit)
    assert pool["game:value_of_anticipation"] == pytest.approx(res.value_of_anticipation)


def test_stackelberg_matches_closed_form_symmetric_differentiated_bertrand() -> None:
    """Verify numerical solution against exact analytical differentiated-Bertrand formulas."""
    # Symmetric operating point: p0=100, q0=100, c=40, eps_own=-2.0, eps_cross=0.5
    # => b = 2.0, c_cross = 0.5, a = 100 + 200 - 50 = 250
    # Follower BR: p_f(p_l) = (a + b*cost + c_cross*p_l) / (2*b) = (250 + 80 + 0.5*p_l) / 4
    #                      = 82.5 + 0.125*p_l
    # Nash fixed point: p_n = 82.5 / (1 - 0.125) = 82.5 / 0.875 = 94.285714...
    # Stackelberg: q_l(p_l) = (250 + 0.5*82.5) - (2.0 - 0.5*0.125)*p_l = 291.25 - 1.9375*p_l
    # Optimal p_l* = (291.25 + 1.9375*40) / (2 * 1.9375) = 368.75 / 3.875 = 95.161290...
    # Follower reply p_f* = 82.5 + 0.125 * 95.161290... = 94.395161...
    sym = FirmDemandInput(
        current_price=100.0,
        unit_cost=40.0,
        current_monthly_units=100.0,
        own_price_elasticity=-2.0,
        cross_price_elasticity=0.5,
    )
    req = CompetitivePricingRequest(
        business_id="biz_sym",
        currency=Currency.USD,
        leader=sym,
        follower=sym.model_copy(),
    )
    res = solve_competitive_pricing(req)

    assert res.follower_reaction_slope == pytest.approx(0.125, abs=1e-6)
    assert res.bertrand_nash.leader.price == pytest.approx(82.5 / 0.875, abs=1e-3)
    assert res.bertrand_nash.follower.price == pytest.approx(82.5 / 0.875, abs=1e-3)
    assert res.stackelberg.leader.price == pytest.approx(368.75 / 3.875, abs=1e-3)
    assert res.stackelberg.follower.price == pytest.approx(
        82.5 + 0.125 * (368.75 / 3.875), abs=1e-3
    )
    # In differentiated Bertrand with strategic complements, Stackelberg prices > Nash prices
    assert res.stackelberg.leader.price > res.bertrand_nash.leader.price
    assert res.stackelberg.follower.price > res.bertrand_nash.follower.price
    assert res.first_mover_advantage > 0.0


def test_stackelberg_respects_price_bounds_and_capacity_constraints() -> None:
    req = _sample_request(
        leader=FirmDemandInput(
            current_price=950.0,
            unit_cost=400.0,
            current_monthly_units=260.0,
            own_price_elasticity=-1.8,
            cross_price_elasticity=0.6,
            min_price=800.0,
            max_price=920.0,
            capacity_units=180.0,
        )
    )
    res = solve_competitive_pricing(req)
    assert 800.0 <= res.stackelberg.leader.price <= 920.0
    assert res.stackelberg.leader.units <= 180.0 + 1e-4
    assert (
        "leader_max_price" in res.active_constraints
        or "leader_capacity" in res.active_constraints
    )


def test_stackelberg_rejects_economically_invalid_cross_dominance() -> None:
    bad = FirmDemandInput(
        current_price=100.0,
        unit_cost=40.0,
        current_monthly_units=100.0,
        own_price_elasticity=-0.5,
        cross_price_elasticity=1.0,
    )
    req = CompetitivePricingRequest(
        business_id="biz_bad",
        currency=Currency.USD,
        leader=bad,
        follower=bad.model_copy(),
    )
    with pytest.raises(GameTheoryModelError, match="cross-price effects"):
        solve_competitive_pricing(req)


def test_api_stackelberg_endpoint_solves_and_validates() -> None:
    token = "gt-test-token"
    secret = "gt-test-hmac-secret-at-least-32-chars"
    app = create_app(
        orchestrator=build_offline_orchestrator(),
        service_token=token,
        hmac_secret=secret,
    )
    client = TestClient(app)

    payload = _sample_request().model_dump(mode="json")
    raw = json.dumps(payload).encode("utf-8")
    ts = str(int(time.time()))
    sig = compute_or_signature(timestamp=ts, raw_body=raw, secret=secret)
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {token}",
        "X-Timestamp": ts,
        "X-Signature": sig,
    }

    resp = client.post("/v1/game-theory/stackelberg", content=raw, headers=headers)
    assert resp.status_code == 200
    body = resp.json()
    assert body["model"] == "stackelberg_price_leadership"
    assert body["nash_converged"] is True
    assert (
        body["stackelberg"]["leader"]["profit"]
        >= body["bertrand_nash"]["leader"]["profit"] - 1e-4
    )

    # Invalid demand system returns 400
    bad_payload = dict(payload)
    bad_payload["leader"] = {
        **payload["leader"],
        "own_price_elasticity": -0.3,
        "cross_price_elasticity": 1.2,
    }
    bad_payload["follower"] = {
        **payload["follower"],
        "own_price_elasticity": -0.3,
        "cross_price_elasticity": 1.2,
    }
    raw_bad = json.dumps(bad_payload).encode("utf-8")
    sig_bad = compute_or_signature(timestamp=ts, raw_body=raw_bad, secret=secret)
    bad_headers = {**headers, "X-Signature": sig_bad}
    resp_bad = client.post("/v1/game-theory/stackelberg", content=raw_bad, headers=bad_headers)
    assert resp_bad.status_code == 400
