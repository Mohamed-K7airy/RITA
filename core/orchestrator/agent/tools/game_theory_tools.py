"""Game-Theory Agent Tool (`core/orchestrator/agent/tools/game_theory_tools.py`).

`simulate_competitor_response` runs the deterministic Stackelberg / Bertrand-Nash pricing
game from `core/game_theory`. The LLM NEVER computes equilibrium prices itself: it only
supplies the competitor's observable inputs, and every resulting number is registered as a
verified `[[game.*]]` slot so the Trust Gate can check the narrated answer.
"""

from __future__ import annotations

from typing import Any

from pydantic import Field

from core.contracts.common import Locale
from core.contracts.game_theory import (
    DEFAULT_CROSS_PRICE_ELASTICITY,
    DEFAULT_OWN_PRICE_ELASTICITY,
    CompetitivePricingRequest,
    CompetitivePricingResult,
    FirmDemandInput,
)
from core.diagnostic.question_bank import get_next_diagnostic_questions, prioritize_missing_facts
from core.game_theory import GameTheoryModelError, solve_competitive_pricing
from core.orchestrator.agent.tools.base import (
    AgentToolArgs,
    AgentToolOutput,
    BaseAgentTool,
    ToolExecutionContext,
)


class SimulateCompetitorResponseArgs(AgentToolArgs):
    competitor_price: float | None = Field(
        default=None,
        gt=0.0,
        description=(
            "Competitor's current selling price for a comparable product/order "
            "(REQUIRED — ask the user if unknown; never guess it)."
        ),
    )
    competitor_label: str = Field(
        default="main competitor",
        max_length=80,
        description="Short name of the competitor being modelled.",
    )
    competitor_unit_cost: float | None = Field(
        default=None,
        ge=0.0,
        description="Competitor's estimated variable cost per unit (defaults to ours).",
    )
    competitor_monthly_units: float | None = Field(
        default=None,
        gt=0.0,
        description="Competitor's estimated monthly units/orders (defaults to ours).",
    )
    own_price: float | None = Field(
        default=None,
        gt=0.0,
        description="Override for our current price (defaults to profile avg_order_value).",
    )
    own_unit_cost: float | None = Field(
        default=None,
        ge=0.0,
        description=(
            "Override for our variable cost per unit (defaults to profile cogs_per_order + "
            "shipping_cost_per_order)."
        ),
    )
    own_monthly_units: float | None = Field(
        default=None,
        gt=0.0,
        description="Override for our monthly units (defaults to profile monthly_orders).",
    )
    own_price_elasticity: float | None = Field(
        default=None,
        le=-0.05,
        ge=-10.0,
        description="Our own-price elasticity (negative). Leave empty to use a flagged benchmark.",
    )
    cross_price_elasticity: float | None = Field(
        default=None,
        ge=0.0,
        le=10.0,
        description="How much our demand rises (%) when the competitor raises price by 1%.",
    )
    competitor_own_price_elasticity: float | None = Field(default=None, le=-0.05, ge=-10.0)
    competitor_cross_price_elasticity: float | None = Field(default=None, ge=0.0, le=10.0)
    min_price: float | None = Field(default=None, gt=0.0, description="Lowest price we accept.")
    max_price: float | None = Field(default=None, gt=0.0, description="Highest price we accept.")


_COMPETITOR_PRICE_QUESTION = {
    Locale.AR: "المنافس الأساسي بيبيع نفس المنتج تقريبًا بكام؟",
    Locale.EN: "Roughly what price does your main competitor charge for a comparable product?",
}


class SimulateCompetitorResponseTool(BaseAgentTool):
    name = "simulate_competitor_response"
    description = (
        "Game theory (Stackelberg price leadership): compute the profit-maximising price for "
        "the business ANTICIPATING the competitor's best-response price, and compare it with "
        "the simultaneous Bertrand-Nash equilibrium and a naive plan that ignores the "
        "competitor's reaction. Returns verified [[game.*]] slots + elasticity sensitivity."
    )
    when_to_use = (
        "When the user considers changing prices (discounts, price cuts/increases, price war) "
        "and a competitor may react, or asks how competitors will respond to a pricing move."
    )
    when_not_to_use = (
        "For ad-budget allocation (use run_optimization) or when the competitor's price is "
        "unknown (ask for it first)."
    )
    args_schema = SimulateCompetitorResponseArgs

    async def execute(
        self,
        args: SimulateCompetitorResponseArgs,
        ctx: ToolExecutionContext,
    ) -> AgentToolOutput:
        profile = ctx.profile
        own_price = args.own_price or profile.get_numeric("avg_order_value")
        own_units = args.own_monthly_units or profile.get_numeric("monthly_orders")
        own_cost = args.own_unit_cost
        if own_cost is None:
            cogs = profile.get_numeric("cogs_per_order")
            if cogs is not None:
                own_cost = cogs + (profile.get_numeric("shipping_cost_per_order") or 0.0)

        missing_facts: list[str] = []
        if not own_price:
            missing_facts.append("avg_order_value")
        if own_cost is None:
            missing_facts.append("cogs_per_order")
        if not own_units:
            missing_facts.append("monthly_orders")

        questions: list[dict[str, str]] = []
        if missing_facts:
            ordered = prioritize_missing_facts(missing_facts)
            missing_facts = ordered
            questions.extend(
                {"key": k, "question": q}
                for k, q in get_next_diagnostic_questions(
                    ordered, ctx.locale, limit=3, prioritize=True
                )
            )
        if args.competitor_price is None:
            questions.append(
                {
                    "key": "competitor_price",
                    "question": _COMPETITOR_PRICE_QUESTION.get(
                        ctx.locale, _COMPETITOR_PRICE_QUESTION[Locale.EN]
                    ),
                }
            )
        if missing_facts or args.competitor_price is None:
            return AgentToolOutput(
                ok=False,
                status="missing_inputs",
                missing_facts=missing_facts,
                summary={"suggested_questions": questions},
            )

        assert own_price is not None and own_units is not None and own_cost is not None
        assumptions: list[str] = []
        own_eps = args.own_price_elasticity
        if own_eps is None:
            own_eps = DEFAULT_OWN_PRICE_ELASTICITY
            assumptions.append(
                f"Own-price elasticity not provided; benchmark {own_eps} used (see sensitivity)."
            )
        cross_eps = args.cross_price_elasticity
        if cross_eps is None:
            cross_eps = DEFAULT_CROSS_PRICE_ELASTICITY
            assumptions.append(f"Cross-price elasticity not provided; benchmark {cross_eps} used.")
        comp_eps = args.competitor_own_price_elasticity
        if comp_eps is None:
            comp_eps = own_eps
            assumptions.append("Competitor own-price elasticity assumed equal to ours.")
        comp_cross = args.competitor_cross_price_elasticity
        if comp_cross is None:
            comp_cross = cross_eps
            assumptions.append("Competitor cross-price elasticity assumed equal to ours.")
        comp_cost = args.competitor_unit_cost
        if comp_cost is None:
            comp_cost = own_cost
            assumptions.append("Competitor unit cost assumed equal to ours.")
        comp_units = args.competitor_monthly_units
        if comp_units is None:
            comp_units = own_units
            assumptions.append("Competitor monthly volume assumed equal to ours.")

        capacity = profile.get_numeric("monthly_fulfilment_capacity")
        try:
            request = CompetitivePricingRequest(
                business_id=profile.business_id,
                currency=profile.currency,
                competitor_label=args.competitor_label or "main competitor",
                leader=FirmDemandInput(
                    current_price=own_price,
                    unit_cost=own_cost,
                    current_monthly_units=own_units,
                    own_price_elasticity=own_eps,
                    cross_price_elasticity=cross_eps,
                    min_price=args.min_price,
                    max_price=args.max_price,
                    capacity_units=capacity if capacity and capacity > 0 else None,
                ),
                follower=FirmDemandInput(
                    current_price=args.competitor_price,
                    unit_cost=comp_cost,
                    current_monthly_units=comp_units,
                    own_price_elasticity=comp_eps,
                    cross_price_elasticity=comp_cross,
                ),
                assumptions=assumptions,
            )
            result = solve_competitive_pricing(request)
        except (GameTheoryModelError, ValueError) as exc:
            return AgentToolOutput(
                ok=False,
                status="blocked",
                error_message=f"Competitive pricing game could not be solved: {exc}",
            )

        ctx.memory.last_game_result = result
        slots = register_game_slots(ctx, result)
        return AgentToolOutput(
            ok=True,
            status="ok",
            escalate_reasoning=result.value_of_anticipation > 0 and bool(assumptions),
            summary={
                "model": result.model,
                "competitor": result.competitor_label,
                "result": slots,
                "active_constraints": result.active_constraints,
                "assumptions": result.assumptions,
                "nash_converged": result.nash_converged,
                "interpretation_rules": (
                    "Stackelberg = we move first and anticipate the competitor's reply. "
                    "Always mention key assumptions and the elasticity sensitivity range."
                ),
            },
        )


def register_game_slots(
    ctx: ToolExecutionContext,
    result: CompetitivePricingResult,
    *,
    prefix: str = "game",
) -> dict[str, Any]:
    """Register every game-theory number as a verified `[[game.*]]` slot."""
    return ctx.slots.register_game_result(result, prefix=prefix)
