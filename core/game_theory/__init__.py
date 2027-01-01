"""Rita Game-Theory Engine (`core/game_theory`).

Deterministic game-theoretic solvers strictly grounded in classic game theory:
  - **Normal-Form Games (`normal_form.py`):** Exact Pure & Mixed Nash Equilibria +
    exact Linear-Programming Minimax security-level solver (`SciPy HiGHS`).
  - **Single-Leader, Multi-Follower Stackelberg + Backward Induction
    (`multi_follower_stackelberg.py`):** Coordinates Rita's Supervisor (Leader) and
    4 Specialist Agents (Followers) with a Critic Agent Minimax safety audit.
  - **Competitive-Pricing Stackelberg & Bertrand-Nash (`stackelberg.py`):**
    Two-player leader-follower pricing game against an external market competitor.
"""

from core.game_theory.multi_follower_stackelberg import (
    FOLLOWER_ACTIONS,
    FOLLOWER_ROLES,
    LEADER_POLICIES,
    MARKET_SHOCK_STATES,
    MultiFollowerStackelbergCoordinator,
    solve_multi_follower_stackelberg,
)
from core.game_theory.normal_form import (
    MinimaxResult,
    MixedNashEquilibrium,
    NormalFormGame,
    PureNashEquilibrium,
    solve_minimax_lp,
)
from core.game_theory.stackelberg import (
    GameTheoryModelError,
    StackelbergPricingSolver,
    solve_competitive_pricing,
)

__all__ = [
    "FOLLOWER_ACTIONS",
    "FOLLOWER_ROLES",
    "LEADER_POLICIES",
    "MARKET_SHOCK_STATES",
    "GameTheoryModelError",
    "MinimaxResult",
    "MixedNashEquilibrium",
    "MultiFollowerStackelbergCoordinator",
    "NormalFormGame",
    "PureNashEquilibrium",
    "StackelbergPricingSolver",
    "solve_competitive_pricing",
    "solve_minimax_lp",
    "solve_multi_follower_stackelberg",
]
