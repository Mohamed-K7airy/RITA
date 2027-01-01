"""Game-Theory Contracts (`core/contracts/game_theory.py`).

Typed inputs/outputs for Rita's competitive-pricing game engine (`core/game_theory`):
  - Stackelberg price leadership (the business moves first, the competitor best-responds).
  - Simultaneous Bertrand-Nash equilibrium (both set prices at the same time) as a benchmark.
  - "Naive" plan (optimise while assuming the competitor never reacts) to quantify the
    value of anticipating the competitor's reaction.

Rule: pure Pydantic v2 only (no solver / LLM / orchestrator imports).
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from core.contracts.common import Currency

#: Benchmark elasticities used ONLY when the caller does not provide them.
#: Every default that gets used is reported back in `CompetitivePricingResult.assumptions`.
DEFAULT_OWN_PRICE_ELASTICITY = -1.5
DEFAULT_CROSS_PRICE_ELASTICITY = 0.5


class FirmDemandInput(BaseModel):
    """One firm's observed operating point + demand sensitivities (linear demand calibration).

    Demand is calibrated as a differentiated-Bertrand linear system around today's point:
        q_i = a_i - b_i * p_i + c_i * p_j
    with b_i = -own_elasticity * q0 / p0 and c_i = cross_elasticity * q0 / p_j0.
    """

    model_config = ConfigDict(extra="forbid")

    current_price: float = Field(gt=0.0, description="Current selling price per unit/order.")
    unit_cost: float = Field(ge=0.0, description="Variable cost per unit/order.")
    current_monthly_units: float = Field(gt=0.0, description="Current monthly units/orders.")
    own_price_elasticity: float = Field(
        default=DEFAULT_OWN_PRICE_ELASTICITY,
        le=-0.05,
        ge=-10.0,
        description="% change in own demand per 1% change in own price (negative).",
    )
    cross_price_elasticity: float = Field(
        default=DEFAULT_CROSS_PRICE_ELASTICITY,
        ge=0.0,
        le=10.0,
        description="% change in own demand per 1% change in the rival's price (>= 0).",
    )
    min_price: float | None = Field(default=None, gt=0.0)
    max_price: float | None = Field(default=None, gt=0.0)
    capacity_units: float | None = Field(
        default=None,
        gt=0.0,
        description="Optional monthly fulfilment capacity (units sold are capped at this).",
    )

    @model_validator(mode="after")
    def _check_bounds(self) -> FirmDemandInput:
        if (
            self.min_price is not None
            and self.max_price is not None
            and self.min_price > self.max_price
        ):
            raise ValueError("min_price must be <= max_price")
        return self


class CompetitivePricingRequest(BaseModel):
    """Two-player pricing game: `leader` = the Rita user's business, `follower` = competitor."""

    model_config = ConfigDict(extra="forbid")

    business_id: str = Field(min_length=1)
    currency: Currency = Currency.EGP
    competitor_label: str = Field(default="competitor", min_length=1, max_length=80)
    leader: FirmDemandInput
    follower: FirmDemandInput
    assumptions: list[str] = Field(
        default_factory=list,
        description="Human-readable assumptions already applied by the caller (e.g. defaults).",
    )
    sensitivity_steps: tuple[float, ...] = Field(
        default=(0.75, 1.25),
        description="Multipliers applied to the leader's own elasticity for robustness checks.",
    )


class FirmOutcome(BaseModel):
    """Price, demand and profit of one firm at a given price pair."""

    price: float
    units: float
    revenue: float
    profit: float


class MarketOutcome(BaseModel):
    """Joint outcome for both players at one price pair."""

    leader: FirmOutcome
    follower: FirmOutcome


class ElasticitySensitivityPoint(BaseModel):
    """Stackelberg recommendation re-solved under a perturbed own-price elasticity."""

    own_price_elasticity: float
    leader_price: float
    leader_profit: float
    follower_price: float


class CompetitivePricingResult(BaseModel):
    """Deterministic output of the Stackelberg / Bertrand-Nash competitive pricing game."""

    model: Literal["stackelberg_price_leadership"] = "stackelberg_price_leadership"
    business_id: str
    currency: Currency
    competitor_label: str

    baseline: MarketOutcome
    stackelberg: MarketOutcome
    bertrand_nash: MarketOutcome
    naive_plan: MarketOutcome
    naive_assumed_leader_profit: float

    follower_reaction_slope: float = Field(
        description="d(competitor price)/d(our price) on the competitor's best-response curve."
    )
    leader_price_change_pct: float
    follower_price_change_pct: float
    leader_profit_uplift: float
    leader_profit_uplift_pct: float
    value_of_anticipation: float = Field(
        description="Stackelberg profit minus the realised profit of the naive (no-reaction) plan."
    )
    first_mover_advantage: float = Field(
        description="Stackelberg leader profit minus the simultaneous Bertrand-Nash profit."
    )
    nash_converged: bool = True
    active_constraints: list[str] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    sensitivity: list[ElasticitySensitivityPoint] = Field(default_factory=list)

    def verified_number_pool(self) -> dict[str, float]:
        """Flatten every displayed number so `core/trust` can verify narrated claims."""
        pool: dict[str, float] = {}
        for label, outcome in (
            ("baseline", self.baseline),
            ("stackelberg", self.stackelberg),
            ("nash", self.bertrand_nash),
            ("naive", self.naive_plan),
        ):
            for side, firm in (("leader", outcome.leader), ("follower", outcome.follower)):
                for fname in ("price", "units", "revenue", "profit"):
                    pool[f"game:{label}_{side}_{fname}"] = round(getattr(firm, fname), 6)
        pool["game:naive_assumed_leader_profit"] = round(self.naive_assumed_leader_profit, 6)
        pool["game:reaction_slope"] = round(self.follower_reaction_slope, 6)
        pool["game:leader_price_change_pct"] = round(self.leader_price_change_pct, 6)
        pool["game:follower_price_change_pct"] = round(self.follower_price_change_pct, 6)
        pool["game:leader_profit_uplift"] = round(self.leader_profit_uplift, 6)
        pool["game:leader_profit_uplift_pct"] = round(self.leader_profit_uplift_pct, 6)
        pool["game:value_of_anticipation"] = round(self.value_of_anticipation, 6)
        pool["game:first_mover_advantage"] = round(self.first_mover_advantage, 6)
        for idx, pt in enumerate(self.sensitivity):
            pool[f"game:sensitivity_{idx}_elasticity"] = round(pt.own_price_elasticity, 6)
            pool[f"game:sensitivity_{idx}_leader_price"] = round(pt.leader_price, 6)
            pool[f"game:sensitivity_{idx}_leader_profit"] = round(pt.leader_profit, 6)
        return pool
