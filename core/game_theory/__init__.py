"""Rita Game-Theory Engine (`core/game_theory`).

Deterministic competitive-pricing games used by the Competitor Strategist agent:
Stackelberg price leadership, simultaneous Bertrand-Nash, and the naive
"competitor never reacts" plan.
"""

from core.game_theory.stackelberg import (
    GameTheoryModelError,
    StackelbergPricingSolver,
    solve_competitive_pricing,
)

__all__ = [
    "GameTheoryModelError",
    "StackelbergPricingSolver",
    "solve_competitive_pricing",
]
