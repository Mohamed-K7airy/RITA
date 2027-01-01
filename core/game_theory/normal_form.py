"""Normal-Form Games (Pure & Mixed Nash) and Exact LP Minimax Solver (`normal_form.py`).

Pure domain game-theory primitives used by Rita's Multi-Follower Stackelberg coordinator
and Critic Agent Minimax safety audit:

1. **Normal-Form Game (`NormalFormGame`):**
   - General N-player finite strategic-form game with exact payoff lookups.
   - `find_pure_nash_equilibria()`: exact enumeration of all Pure Strategy Nash Equilibria
     (profiles where no player can strictly improve via unilateral deviation).
   - `find_mixed_nash_equilibrium()`: exact 2-player support-enumeration solver plus
     N-player replicator-dynamics / best-response refinement with verified Nash residual
     `epsilon` (max unilateral profitable deviation across all players).

2. **Minimax Zero-Sum / Security-Level Solver (`solve_minimax_lp`):**
   - Given a payoff matrix `U[row_action, col_state]` where the maximizer (business/team)
     chooses a strategy against an adversarial minimizer (worst-case market shock / rival),
     computes BOTH:
       * Pure maximin strategy and guaranteed floor: `max_i min_j U[i, j]`
       * Mixed minimax security strategy and value via exact Linear Programming (`SciPy HiGHS`):
           `max_{p >= 0, sum(p)=1, v} v   s.t.   U^T p >= v * 1`
"""

from __future__ import annotations

import itertools
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
from scipy.optimize import linprog

_EPS_TOL = 1e-7


@dataclass(frozen=True)
class PureNashEquilibrium:
    """Single Pure Strategy Nash Equilibrium of an N-player normal-form game."""

    actions: tuple[str, ...]
    action_indices: tuple[int, ...]
    payoffs: tuple[float, ...]


@dataclass(frozen=True)
class MixedNashEquilibrium:
    """Mixed Strategy Nash Equilibrium (probability distribution per player)."""

    probabilities: tuple[dict[str, float], ...]
    expected_payoffs: tuple[float, ...]
    max_regret_epsilon: float
    is_pure: bool


@dataclass(frozen=True)
class MinimaxResult:
    """Exact Pure & Mixed Minimax (security-level) solution via Linear Programming."""

    pure_strategy: str
    pure_security_value: float
    pure_worst_state: str
    mixed_strategy: dict[str, float]
    mixed_security_value: float
    adversary_mixed_strategy: dict[str, float]
    worst_state_payoffs_by_strategy: dict[str, float]


class NormalFormGame:
    """Finite N-player normal-form game with exact payoff tensors."""

    def __init__(
        self,
        *,
        players: Sequence[str],
        actions: Sequence[Sequence[str]],
        payoffs: Sequence[np.ndarray],
    ) -> None:
        if len(players) < 1:
            raise ValueError("NormalFormGame requires at least 1 player.")
        if len(actions) != len(players) or len(payoffs) != len(players):
            raise ValueError("players, actions, and payoffs must have the same length.")

        self.players: tuple[str, ...] = tuple(players)
        self.actions: tuple[tuple[str, ...], ...] = tuple(tuple(a) for a in actions)
        expected_shape = tuple(len(a) for a in self.actions)
        if any(n == 0 for n in expected_shape):
            raise ValueError("Every player must have at least one action.")

        tensors: list[np.ndarray] = []
        for idx, mat in enumerate(payoffs):
            arr = np.asarray(mat, dtype=float)
            if arr.shape != expected_shape:
                raise ValueError(
                    f"Payoff tensor for player '{self.players[idx]}' has shape {arr.shape}, "
                    f"expected {expected_shape}."
                )
            tensors.append(arr)
        self.payoffs: tuple[np.ndarray, ...] = tuple(tensors)
        self.shape: tuple[int, ...] = expected_shape

    @property
    def num_players(self) -> int:
        return len(self.players)

    def payoff_at(self, action_indices: tuple[int, ...]) -> tuple[float, ...]:
        return tuple(float(tensor[action_indices]) for tensor in self.payoffs)

    def find_pure_nash_equilibria(self, tol: float = _EPS_TOL) -> list[PureNashEquilibrium]:
        """Return every Pure Strategy Nash Equilibrium via exact best-response check."""
        equilibria: list[PureNashEquilibrium] = []
        ranges = [range(n) for n in self.shape]
        for idx_tuple in itertools.product(*ranges):
            is_ne = True
            for p_idx in range(self.num_players):
                current_u = float(self.payoffs[p_idx][idx_tuple])
                best_alt = current_u
                for alt_a in range(self.shape[p_idx]):
                    if alt_a == idx_tuple[p_idx]:
                        continue
                    alt_profile = idx_tuple[:p_idx] + (alt_a,) + idx_tuple[p_idx + 1 :]
                    alt_u = float(self.payoffs[p_idx][alt_profile])
                    if alt_u > best_alt:
                        best_alt = alt_u
                if best_alt > current_u + tol:
                    is_ne = False
                    break
            if is_ne:
                action_names = tuple(
                    self.actions[p][idx_tuple[p]] for p in range(self.num_players)
                )
                equilibria.append(
                    PureNashEquilibrium(
                        actions=action_names,
                        action_indices=idx_tuple,
                        payoffs=self.payoff_at(idx_tuple),
                    )
                )
        return equilibria

    def expected_payoffs(self, mixed: Sequence[np.ndarray]) -> tuple[float, ...]:
        """Compute exact expected payoff for each player under independent mixed strategies."""
        joint = mixed[0]
        for prob in mixed[1:]:
            joint = np.multiply.outer(joint, prob)
        return tuple(float(np.sum(tensor * joint)) for tensor in self.payoffs)

    def unilateral_action_payoffs(
        self,
        player_idx: int,
        mixed: Sequence[np.ndarray],
    ) -> np.ndarray:
        """Expected payoff of each pure action of `player_idx` holding others fixed."""
        u = self.payoffs[player_idx]
        # Contract every axis except `player_idx` from highest axis down so indices stay valid
        for ax in range(self.num_players - 1, -1, -1):
            if ax == player_idx:
                continue
            u = np.tensordot(u, mixed[ax], axes=([ax], [0]))
        return np.asarray(u, dtype=float)

    def max_regret(self, mixed: Sequence[np.ndarray]) -> float:
        """Maximum profitable unilateral deviation (epsilon) across all players."""
        eps = 0.0
        for p_idx in range(self.num_players):
            action_vals = self.unilateral_action_payoffs(p_idx, mixed)
            current = float(np.dot(mixed[p_idx], action_vals))
            regret = float(np.max(action_vals) - current)
            if regret > eps:
                eps = regret
        return max(0.0, eps)

    def _solve_2player_support_mixed(self) -> MixedNashEquilibrium | None:
        """Exact support enumeration for 2-player games (checks all non-empty supports)."""
        if self.num_players != 2:
            return None
        n0, n1 = self.shape
        u0, u1 = self.payoffs[0], self.payoffs[1]

        for k in range(2, min(n0, n1) + 1):
            for supp0 in itertools.combinations(range(n0), k):
                for supp1 in itertools.combinations(range(n1), k):
                    # Solve for player 1's mix over supp1 making player 0 indifferent on supp0
                    p1_sub = _indifference_mix(u0[np.ix_(supp0, supp1)])
                    p0_sub = _indifference_mix(u1[np.ix_(supp0, supp1)].T)
                    if p0_sub is None or p1_sub is None:
                        continue
                    mix0 = np.zeros(n0, dtype=float)
                    mix1 = np.zeros(n1, dtype=float)
                    mix0[list(supp0)] = p0_sub
                    mix1[list(supp1)] = p1_sub
                    eps = self.max_regret((mix0, mix1))
                    if eps <= 1e-6:
                        return self._wrap_mixed((mix0, mix1), eps)
        return None

    def find_mixed_nash_equilibrium(
        self,
        *,
        max_iters: int = 4000,
        tol: float = 1e-6,
    ) -> MixedNashEquilibrium:
        """Find a Nash Equilibrium (pure if one exists, otherwise mixed).

        Uses exact 2-player support enumeration for 2-player games, and damped
        replicator / logit-best-response dynamics with exact regret verification for N players.
        """
        pure = self.find_pure_nash_equilibria()
        if pure:
            eq = pure[0]
            probs = []
            for p_idx, a_idx in enumerate(eq.action_indices):
                vec = np.zeros(self.shape[p_idx], dtype=float)
                vec[a_idx] = 1.0
                probs.append(vec)
            return self._wrap_mixed(probs, 0.0)

        if self.num_players == 2:
            exact_2p = self._solve_2player_support_mixed()
            if exact_2p is not None:
                return exact_2p

        # Multi-start N-player solver: damped multiplicative-weights / replicator updates
        best_mix: list[np.ndarray] | None = None
        best_eps = float("inf")

        starts: list[list[np.ndarray]] = [
            [np.full(n, 1.0 / n, dtype=float) for n in self.shape],
        ]
        # Add deterministic asymmetric starts to escape symmetric cycles
        for seed_idx in range(min(4, self.num_players)):
            start = []
            for p_idx, n in enumerate(self.shape):
                vec = np.full(n, 1.0 / n, dtype=float)
                if n >= 2:
                    shift = 0.15 if (p_idx + seed_idx) % 2 == 0 else -0.15
                    vec[0] = max(0.05, vec[0] + shift)
                    vec[1] = max(0.05, vec[1] - shift)
                    vec /= np.sum(vec)
                start.append(vec)
            starts.append(start)

        for init_mix in starts:
            mix = [v.copy() for v in init_mix]
            avg_mix = [v.copy() for v in init_mix]
            scale = max(
                1.0,
                max(float(np.ptp(t)) for t in self.payoffs),
            )
            for t in range(1, max_iters + 1):
                eps = self.max_regret(mix)
                if eps < best_eps:
                    best_eps = eps
                    best_mix = [v.copy() for v in mix]
                    if best_eps <= tol:
                        return self._wrap_mixed(best_mix, best_eps)

                eta = 0.25 / np.sqrt(t)
                new_mix: list[np.ndarray] = []
                for p_idx in range(self.num_players):
                    vals = self.unilateral_action_payoffs(p_idx, mix)
                    centered = (vals - float(np.max(vals))) / scale
                    weights = mix[p_idx] * np.exp(eta * centered)
                    w_sum = float(np.sum(weights))
                    updated = weights / w_sum if w_sum > 1e-15 else np.full(
                        self.shape[p_idx], 1.0 / self.shape[p_idx]
                    )
                    new_mix.append(updated)
                mix = new_mix
                for p_idx in range(self.num_players):
                    avg_mix[p_idx] = (avg_mix[p_idx] * t + mix[p_idx]) / (t + 1)

            avg_eps = self.max_regret(avg_mix)
            if avg_eps < best_eps:
                best_eps = avg_eps
                best_mix = [v.copy() for v in avg_mix]

        assert best_mix is not None
        return self._wrap_mixed(best_mix, best_eps)

    def _wrap_mixed(
        self,
        mixed: Sequence[np.ndarray],
        eps: float,
    ) -> MixedNashEquilibrium:
        probs: list[dict[str, float]] = []
        is_pure = True
        for p_idx, vec in enumerate(mixed):
            cleaned = np.where(vec < 1e-6, 0.0, vec)
            total = float(np.sum(cleaned))
            if total > 0:
                cleaned = cleaned / total
            if float(np.max(cleaned)) < 1.0 - 1e-5:
                is_pure = False
            probs.append(
                {
                    self.actions[p_idx][a_idx]: round(float(cleaned[a_idx]), 6)
                    for a_idx in range(self.shape[p_idx])
                }
            )
        exp_u = tuple(round(val, 4) for val in self.expected_payoffs(mixed))
        return MixedNashEquilibrium(
            probabilities=tuple(probs),
            expected_payoffs=exp_u,
            max_regret_epsilon=round(float(eps), 8),
            is_pure=is_pure,
        )


def _indifference_mix(payoff_submatrix: np.ndarray) -> np.ndarray | None:
    """Solve `M @ q = v * 1, sum(q) = 1, q > 0` for a square submatrix `M`."""
    k = payoff_submatrix.shape[0]
    a_mat = np.zeros((k + 1, k + 1), dtype=float)
    a_mat[:k, :k] = payoff_submatrix
    a_mat[:k, k] = -1.0
    a_mat[k, :k] = 1.0
    rhs = np.zeros(k + 1, dtype=float)
    rhs[k] = 1.0
    try:
        sol = np.linalg.solve(a_mat, rhs)
    except np.linalg.LinAlgError:
        return None
    q = sol[:k]
    if np.any(q < -1e-9):
        return None
    q = np.maximum(q, 0.0)
    total = float(np.sum(q))
    if total <= 1e-12:
        return None
    return q / total


def solve_minimax_lp(
    *,
    strategies: Sequence[str],
    market_states: Sequence[str],
    payoff_matrix: Sequence[Sequence[float]] | np.ndarray,
) -> MinimaxResult:
    """Solve exact Pure & Mixed Minimax (two-player zero-sum security level) via LP.

    `payoff_matrix[i][j]` is the business/team payoff when playing `strategies[i]` and
    nature/adversary plays `market_states[j]`.
    """
    mat = np.asarray(payoff_matrix, dtype=float)
    n_strat, n_states = len(strategies), len(market_states)
    if mat.shape != (n_strat, n_states) or n_strat == 0 or n_states == 0:
        raise ValueError(
            f"payoff_matrix shape {mat.shape} does not match ({n_strat}, {n_states})."
        )

    # 1. Pure Maximin: max_i min_j U[i, j]
    row_mins = np.min(mat, axis=1)
    best_pure_idx = int(np.argmax(row_mins))
    worst_col_for_best = int(np.argmin(mat[best_pure_idx]))
    pure_val = float(row_mins[best_pure_idx])

    # 2. Mixed Minimax via LP (HiGHS):
    # Variables x = [p_0, ..., p_{n-1}, v]
    # Minimize -v  s.t.  -U^T p + v * 1 <= 0,  sum(p) = 1,  p >= 0, v free
    c_obj = np.zeros(n_strat + 1, dtype=float)
    c_obj[-1] = -1.0

    a_ub = np.hstack([-mat.T, np.ones((n_states, 1), dtype=float)])
    b_ub = np.zeros(n_states, dtype=float)

    a_eq = np.zeros((1, n_strat + 1), dtype=float)
    a_eq[0, :n_strat] = 1.0
    b_eq = np.array([1.0], dtype=float)

    bounds = [(0.0, 1.0)] * n_strat + [(None, None)]
    res = linprog(
        c=c_obj,
        A_ub=a_ub,
        b_ub=b_ub,
        A_eq=a_eq,
        b_eq=b_eq,
        bounds=bounds,
        method="highs",
    )
    if not res.success or res.x is None:
        raise RuntimeError(f"Minimax LP failed to solve: {res.message}")

    p_mix = np.maximum(res.x[:n_strat], 0.0)
    p_sum = float(np.sum(p_mix))
    if p_sum > 0:
        p_mix /= p_sum
    mixed_val = float(res.x[-1])

    # Dual LP for the adversary's minimax mix (min_q max_i (U q)_i)
    c_adv = np.zeros(n_states + 1, dtype=float)
    c_adv[-1] = 1.0
    a_ub_adv = np.hstack([mat, -np.ones((n_strat, 1), dtype=float)])
    b_ub_adv = np.zeros(n_strat, dtype=float)
    a_eq_adv = np.zeros((1, n_states + 1), dtype=float)
    a_eq_adv[0, :n_states] = 1.0
    bounds_adv = [(0.0, 1.0)] * n_states + [(None, None)]
    res_adv = linprog(
        c=c_adv,
        A_ub=a_ub_adv,
        b_ub=b_ub_adv,
        A_eq=a_eq_adv,
        b_eq=b_eq,
        bounds=bounds_adv,
        method="highs",
    )
    if res_adv.success and res_adv.x is not None:
        q_mix = np.maximum(res_adv.x[:n_states], 0.0)
        q_sum = float(np.sum(q_mix))
        if q_sum > 0:
            q_mix /= q_sum
    else:
        q_mix = np.zeros(n_states, dtype=float)
        q_mix[worst_col_for_best] = 1.0

    return MinimaxResult(
        pure_strategy=strategies[best_pure_idx],
        pure_security_value=round(pure_val, 4),
        pure_worst_state=market_states[worst_col_for_best],
        mixed_strategy={
            strategies[i]: round(float(p_mix[i]), 6) for i in range(n_strat)
        },
        mixed_security_value=round(mixed_val, 4),
        adversary_mixed_strategy={
            market_states[j]: round(float(q_mix[j]), 6) for j in range(n_states)
        },
        worst_state_payoffs_by_strategy={
            strategies[i]: round(float(row_mins[i]), 4) for i in range(n_strat)
        },
    )
