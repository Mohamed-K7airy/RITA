"""Stackelberg Price Leadership & Bertrand-Nash Solver (`core/game_theory/stackelberg.py`).

Two-player differentiated-Bertrand pricing game, calibrated from business-friendly inputs:

    q_i(p_i, p_j) = max(0, a_i - b_i * p_i + c_i * p_j)        (linear demand)
    sold_i        = min(capacity_i, q_i)                        (optional capacity cap)
    profit_i      = (p_i - unit_cost_i) * sold_i

Calibration at today's operating point (p0_i, q0_i, p0_j) with point elasticities:
    b_i = -own_elasticity_i   * q0_i / p0_i
    c_i =  cross_elasticity_i * q0_i / p0_j
    a_i =  q0_i + b_i * p0_i - c_i * p0_j

Solved games (all deterministic, no LLM involvement):
  1. **Stackelberg** — the business (leader) commits to a price first; the competitor
     (follower) observes it and plays its best response. The leader maximises profit
     *anticipating* that reaction (backward induction / subgame-perfect equilibrium).
  2. **Bertrand-Nash** — both choose prices simultaneously (fixed point of best responses).
  3. **Naive plan** — the leader optimises assuming the competitor keeps today's price,
     then the competitor reacts anyway. The gap vs. Stackelberg is the *value of anticipation*.

Best responses are solved exactly from the closed-form candidates of each piecewise-
quadratic profit function (stationary point, capacity kink, choke price, bounds). The
leader's Stackelberg problem is 1-D and piecewise smooth, so it is solved by combining
the analytic candidates with a dense grid and a bounded Brent refinement.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

from scipy.optimize import minimize_scalar

from core.contracts.game_theory import (
    CompetitivePricingRequest,
    CompetitivePricingResult,
    ElasticitySensitivityPoint,
    FirmDemandInput,
    FirmOutcome,
    MarketOutcome,
)

_GRID_POINTS = 2001
_NASH_MAX_ITER = 2000
_NASH_TOL = 1e-9
_BOUND_TOL = 1e-6


class GameTheoryModelError(ValueError):
    """Raised when the calibrated demand system is economically invalid."""


@dataclass(frozen=True)
class _Firm:
    """Calibrated linear demand + cost + bounds for one player."""

    a: float
    b: float
    c: float
    unit_cost: float
    lo: float
    hi: float
    capacity: float | None

    def units(self, own_price: float, rival_price: float) -> float:
        raw = self.a - self.b * own_price + self.c * rival_price
        q = max(0.0, raw)
        if self.capacity is not None:
            q = min(q, self.capacity)
        return q

    def profit(self, own_price: float, rival_price: float) -> float:
        return (own_price - self.unit_cost) * self.units(own_price, rival_price)

    def best_response(self, rival_price: float) -> float:
        """Exact profit-maximising price against a fixed rival price."""
        intercept = self.a + self.c * rival_price
        candidates = [
            (intercept + self.b * self.unit_cost) / (2.0 * self.b),  # interior stationary point
            intercept / self.b,  # choke price (demand hits zero)
            self.unit_cost,
            self.lo,
        ]
        if self.capacity is not None:
            candidates.append((intercept - self.capacity) / self.b)  # capacity kink
        if math.isfinite(self.hi):
            candidates.append(self.hi)

        best_p = self.lo
        best_v = -math.inf
        for cand in candidates:
            p = min(max(cand, self.lo), self.hi)
            v = self.profit(p, rival_price)
            # Tie-break towards the higher price (pricing out instead of selling at a loss)
            if v > best_v + 1e-9 or (abs(v - best_v) <= 1e-9 and p > best_p):
                best_p, best_v = p, v
        return best_p


def _calibrate(own: FirmDemandInput, rival_current_price: float) -> _Firm:
    q0 = own.current_monthly_units
    p0 = own.current_price
    b = -own.own_price_elasticity * q0 / p0
    c = own.cross_price_elasticity * q0 / rival_current_price
    a = q0 + b * p0 - c * rival_current_price
    lo = own.min_price if own.min_price is not None else 0.0
    hi = own.max_price if own.max_price is not None else math.inf
    return _Firm(a=a, b=b, c=c, unit_cost=own.unit_cost, lo=lo, hi=hi, capacity=own.capacity_units)


def _outcome(firm: _Firm, own_price: float, rival_price: float) -> FirmOutcome:
    units = firm.units(own_price, rival_price)
    return FirmOutcome(
        price=round(own_price, 4),
        units=round(units, 4),
        revenue=round(own_price * units, 4),
        profit=round((own_price - firm.unit_cost) * units, 4),
    )


def _market(leader: _Firm, follower: _Firm, p_l: float, p_f: float) -> MarketOutcome:
    return MarketOutcome(
        leader=_outcome(leader, p_l, p_f),
        follower=_outcome(follower, p_f, p_l),
    )


def _leader_search_ceiling(leader: _Firm, follower: _Firm, start: float) -> float:
    """Smallest doubling of `start` where the leader sells nothing (or its max price)."""
    if math.isfinite(leader.hi):
        return leader.hi
    p = max(start, leader.unit_cost, 1e-6)
    for _ in range(80):
        if leader.units(p, follower.best_response(p)) <= 0.0:
            return p
        p *= 2.0
    return p


def _solve_stackelberg(leader: _Firm, follower: _Firm, start_price: float) -> tuple[float, float]:
    """Return `(leader_price, follower_price)` at the subgame-perfect equilibrium."""

    def leader_value(p: float) -> float:
        return leader.profit(p, follower.best_response(p))

    lo = leader.lo
    hi = _leader_search_ceiling(leader, follower, start_price)
    if hi <= lo:
        return lo, follower.best_response(lo)

    candidates: list[float] = [lo, hi, start_price, leader.unit_cost]
    # Analytic interior candidate with the follower on its interior reaction line
    react_intercept = (follower.a + follower.b * follower.unit_cost) / (2.0 * follower.b)
    react_slope = follower.c / (2.0 * follower.b)
    alpha = leader.a + leader.c * react_intercept
    beta = leader.b - leader.c * react_slope
    if beta > 0:
        candidates.append((alpha + beta * leader.unit_cost) / (2.0 * beta))
        if leader.capacity is not None:
            candidates.append((alpha - leader.capacity) / beta)
    step = (hi - lo) / (_GRID_POINTS - 1)
    candidates.extend(lo + i * step for i in range(_GRID_POINTS))

    best_p = lo
    best_v = -math.inf
    for cand in candidates:
        p = min(max(cand, lo), hi)
        v = leader_value(p)
        if v > best_v + 1e-9:
            best_p, best_v = p, v

    # Bounded Brent refinement inside the best grid bracket
    left = max(lo, best_p - step)
    right = min(hi, best_p + step)
    if right - left > 1e-12:
        refined = minimize_scalar(
            lambda x: -leader_value(x),
            bounds=(left, right),
            method="bounded",
            options={"xatol": 1e-10},
        )
        if refined.success and -refined.fun > best_v + 1e-9:
            best_p = float(refined.x)
    return best_p, follower.best_response(best_p)


def _solve_nash(
    leader: _Firm,
    follower: _Firm,
    start_l: float,
    start_f: float,
) -> tuple[float, float, bool]:
    """Gauss-Seidel best-response iteration to the simultaneous Bertrand-Nash equilibrium."""
    p_l, p_f = start_l, start_f
    for _ in range(_NASH_MAX_ITER):
        new_l = leader.best_response(p_f)
        new_f = follower.best_response(new_l)
        delta = max(abs(new_l - p_l), abs(new_f - p_f))
        p_l, p_f = new_l, new_f
        if delta <= _NASH_TOL * (1.0 + abs(p_l) + abs(p_f)):
            return p_l, p_f, True
    return p_l, p_f, False


def _pct(new: float, old: float) -> float:
    return 0.0 if abs(old) < 1e-12 else (new - old) / abs(old) * 100.0


def solve_competitive_pricing(request: CompetitivePricingRequest) -> CompetitivePricingResult:
    """Solve the Stackelberg, Bertrand-Nash and naive pricing games for one request."""
    lead_in, foll_in = request.leader, request.follower
    leader = _calibrate(lead_in, foll_in.current_price)
    follower = _calibrate(foll_in, lead_in.current_price)

    if leader.b * follower.b <= leader.c * follower.c:
        raise GameTheoryModelError(
            "Invalid demand system: cross-price effects are at least as strong as own-price "
            "effects (need |own elasticity| effects to dominate). Lower the cross-price "
            "elasticities or raise the own-price elasticities."
        )

    p_l0, p_f0 = lead_in.current_price, foll_in.current_price
    baseline = _market(leader, follower, p_l0, p_f0)

    s_l, s_f = _solve_stackelberg(leader, follower, p_l0)
    stackelberg = _market(leader, follower, s_l, s_f)

    n_l, n_f, converged = _solve_nash(leader, follower, p_l0, p_f0)
    nash = _market(leader, follower, n_l, n_f)

    naive_l = leader.best_response(p_f0)
    naive_assumed = leader.profit(naive_l, p_f0)
    naive_f = follower.best_response(naive_l)
    naive = _market(leader, follower, naive_l, naive_f)

    active: list[str] = []
    if lead_in.min_price is not None and abs(s_l - lead_in.min_price) <= _BOUND_TOL:
        active.append("leader_min_price")
    if lead_in.max_price is not None and abs(s_l - lead_in.max_price) <= _BOUND_TOL:
        active.append("leader_max_price")
    if leader.capacity is not None and stackelberg.leader.units >= leader.capacity - 1e-6:
        active.append("leader_capacity")
    if stackelberg.follower.units <= 1e-9:
        active.append("competitor_priced_out")
    if follower.capacity is not None and stackelberg.follower.units >= follower.capacity - 1e-6:
        active.append("competitor_capacity")

    sensitivity: list[ElasticitySensitivityPoint] = []
    for mult in request.sensitivity_steps:
        eps = min(-0.05, max(-10.0, lead_in.own_price_elasticity * mult))
        alt_leader_in = lead_in.model_copy(update={"own_price_elasticity": eps})
        alt_leader = _calibrate(alt_leader_in, p_f0)
        if alt_leader.b * follower.b <= alt_leader.c * follower.c:
            continue
        a_l, a_f = _solve_stackelberg(alt_leader, follower, p_l0)
        sensitivity.append(
            ElasticitySensitivityPoint(
                own_price_elasticity=round(eps, 4),
                leader_price=round(a_l, 4),
                leader_profit=round(alt_leader.profit(a_l, a_f), 4),
                follower_price=round(a_f, 4),
            )
        )

    uplift = stackelberg.leader.profit - baseline.leader.profit
    return CompetitivePricingResult(
        business_id=request.business_id,
        currency=request.currency,
        competitor_label=request.competitor_label,
        baseline=baseline,
        stackelberg=stackelberg,
        bertrand_nash=nash,
        naive_plan=naive,
        naive_assumed_leader_profit=round(naive_assumed, 4),
        follower_reaction_slope=round(follower.c / (2.0 * follower.b), 6),
        leader_price_change_pct=round(_pct(s_l, p_l0), 4),
        follower_price_change_pct=round(_pct(s_f, p_f0), 4),
        leader_profit_uplift=round(uplift, 4),
        leader_profit_uplift_pct=round(_pct(stackelberg.leader.profit, baseline.leader.profit), 4),
        value_of_anticipation=round(stackelberg.leader.profit - naive.leader.profit, 4),
        first_mover_advantage=round(stackelberg.leader.profit - nash.leader.profit, 4),
        nash_converged=converged,
        active_constraints=active,
        assumptions=list(request.assumptions),
        sensitivity=sensitivity,
    )


class StackelbergPricingSolver:
    """Thin object wrapper so the game engine can be injected like other Rita engines."""

    name = "stackelberg_price_leadership"

    def solve(self, request: CompetitivePricingRequest) -> CompetitivePricingResult:
        return solve_competitive_pricing(request)
