"""Living Business Profile & Diagnostic Readiness tools (`profile_tools.py`)."""

from __future__ import annotations

import re
from typing import Any, Literal

from pydantic import BaseModel, Field

from core.contracts.events import ProfileFactPatchItem, ProfilePatchData, ProfilePatchEvent
from core.contracts.facts import CanonicalFactKey
from core.diagnostic.extractor import _quote_is_grounded, _validate_and_build_fact
from core.diagnostic.question_bank import get_next_diagnostic_questions, prioritize_missing_facts
from core.orchestrator.agent.tools.base import (
    AgentToolArgs,
    AgentToolOutput,
    BaseAgentTool,
    ToolExecutionContext,
)
from core.orchestrator.tool_bridge import missing_facts_for_budget_or

_ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")


class FactEntryInput(BaseModel):
    """Single business fact stated explicitly by the user."""

    key: CanonicalFactKey
    value: float = Field(description="Numeric value. For ratios/percentages, 0.22 or 22 both work.")
    evidence_quote: str = Field(
        min_length=1,
        description="Exact quote copied from the user's message proving they stated this number.",
    )
    confidence: float = Field(default=0.95, ge=0.0, le=1.0)


class SaveBusinessFactsArgs(AgentToolArgs):
    facts: list[FactEntryInput] = Field(
        min_length=1,
        description="List of verified canonical facts explicitly stated or corrected by the user.",
    )
    is_correction: bool = Field(
        default=False,
        description="Set True when the user is explicitly correcting an earlier metric.",
    )


class SaveBusinessFactsTool(BaseAgentTool):
    name = "save_business_facts"
    description = (
        "Persist business metrics explicitly stated or corrected by the user into the "
        "versioned Living Business Profile and re-classify stage & bottleneck."
    )
    when_to_use = (
        "Whenever the user provides new business numbers (budget, AOV, COGS, shipping, "
        "return rate, orders, capacity, working capital, profit target) or corrects metrics."
    )
    when_not_to_use = (
        "Do NOT use for hypothetical 'what-if' scenarios (use `compare_scenarios` or "
        "`scenario_overrides` instead) and NEVER invent numbers the user did not state."
    )
    args_schema = SaveBusinessFactsArgs

    async def execute(
        self,
        args: SaveBusinessFactsArgs,
        ctx: ToolExecutionContext,
    ) -> AgentToolOutput:
        normalized_msg = ctx.sanitized_message.translate(_ARABIC_DIGITS)
        accepted = []
        rejected: list[dict[str, str]] = []
        conflicts: list[dict[str, Any]] = []

        for item in args.facts:
            if not _quote_is_grounded(item.evidence_quote, normalized_msg):
                # Allow bare numeric answer when user directly replies to pending question
                raw_digits = re.findall(r"\d+(?:\.\d+)?", normalized_msg.replace(",", ""))
                val_str = str(int(item.value)) if item.value.is_integer() else str(item.value)
                if not (ctx.memory.awaiting_fact_keys and val_str in raw_digits):
                    rejected.append(
                        {
                            "key": item.key.value,
                            "reason": (
                                f"evidence_quote {item.evidence_quote!r} is not grounded in "
                                "the user's message."
                            ),
                        }
                    )
                    continue

            fact = _validate_and_build_fact(
                key=item.key,
                value=item.value,
                profile=ctx.profile,
                source_ref=f"Agent chat ({ctx.locale.value}): {item.evidence_quote[:80]}",
                confidence=item.confidence,
            )
            if fact is None:
                rejected.append(
                    {
                        "key": item.key.value,
                        "reason": (
                            f"Value {item.value} is outside valid bounds for {item.key.value}."
                        ),
                    }
                )
                continue

            prev = ctx.profile.facts.get(fact.key)
            if (
                prev is not None
                and isinstance(prev.value, (int, float))
                and isinstance(fact.value, (int, float))
                and abs(float(prev.value) - float(fact.value)) > 1e-6
                and not args.is_correction
            ):
                conflicts.append(
                    {
                        "key": fact.key,
                        "previous": prev.value,
                        "new": fact.value,
                    }
                )
            accepted.append(fact)

        if not accepted:
            return AgentToolOutput(
                ok=False,
                status="blocked",
                error_message="No facts passed grounding/bounds validation.",
                summary={"rejected": rejected},
            )

        ctx.profile = ctx.profile.upsert_facts(accepted)
        await ctx.profile_repo.upsert_facts(
            ctx.profile.business_id,
            list(ctx.profile.facts.values()),
        )
        stage, bottleneck = ctx.extractor.classify_business(ctx.profile)
        ctx.profile = ctx.profile.model_copy(update={"stage": stage, "bottleneck": bottleneck})
        ctx.profile_changed = True
        ctx.memory.invalidate_caches()
        ctx.memory.clear_pending_questions()
        slots_summary = ctx.slots.register_profile(ctx.profile)

        patch_event = ProfilePatchEvent(
            data=ProfilePatchData(
                facts_updated=[
                    ProfileFactPatchItem(
                        key=f.key,
                        value=ctx.profile.facts[f.key].value,
                        currency=ctx.profile.facts[f.key].currency,
                        type=ctx.profile.facts[f.key].provenance_type,
                        version=ctx.profile.facts[f.key].version,
                    )
                    for f in accepted
                ]
            )
        )

        saved_keys = [f.key for f in accepted]
        return AgentToolOutput(
            ok=True,
            status="ok",
            escalate_reasoning=bool(conflicts),
            summary={
                "saved_facts": {k: slots_summary[k] for k in saved_keys if k in slots_summary},
                "rejected": rejected,
                "conflicts_detected": conflicts,
                "stage": ctx.profile.stage.value,
                "bottleneck": ctx.profile.bottleneck.value,
            },
            emitted_events=[patch_event],
        )


class GetProfileDetailsArgs(AgentToolArgs):
    keys: list[CanonicalFactKey] | None = Field(
        default=None,
        description="Specific fact keys to inspect (omit to inspect all stored facts).",
    )
    include_history: bool = Field(
        default=False,
        description="Include version history if supported by the profile repository.",
    )


class GetProfileDetailsTool(BaseAgentTool):
    name = "get_profile_details"
    description = (
        "Inspect detailed facts, provenance, versions, and optional history from the profile."
    )
    when_to_use = "When you need exact provenance, source_ref, or version history of stored facts."
    when_not_to_use = (
        "When the compact profile summary in your context already answers your question."
    )
    args_schema = GetProfileDetailsArgs

    async def execute(
        self,
        args: GetProfileDetailsArgs,
        ctx: ToolExecutionContext,
    ) -> AgentToolOutput:
        target_keys = (
            [k.value for k in args.keys] if args.keys else sorted(ctx.profile.facts.keys())
        )
        slots_map = ctx.slots.register_profile(ctx.profile)
        details: dict[str, Any] = {}
        for key in target_keys:
            fact = ctx.profile.facts.get(key)
            if fact is None:
                continue
            entry: dict[str, Any] = {
                "slot": slots_map[key]["slot"] if key in slots_map else None,
                "display": slots_map[key]["display"] if key in slots_map else str(fact.value),
                "version": fact.version,
                "provenance": fact.provenance_type.value,
                "source_ref": fact.source_ref,
                "as_of": fact.as_of.isoformat(),
            }
            if args.include_history and hasattr(ctx.profile_repo, "get_fact_history"):
                history = ctx.profile_repo.get_fact_history(ctx.profile.business_id, key)
                entry["history_versions"] = [
                    {"version": h.version, "value": h.value, "source_ref": h.source_ref}
                    for h in history[-5:]
                ]
            details[key] = entry

        return AgentToolOutput(
            ok=True,
            status="ok",
            summary={
                "business_id": ctx.profile.business_id,
                "niche": ctx.profile.niche,
                "stage": ctx.profile.stage.value,
                "bottleneck": ctx.profile.bottleneck.value,
                "facts": details,
            },
        )


GoalType = Literal[
    "budget_allocation",
    "unit_economics",
    "pricing_product_mix",
    "inventory_cashflow",
    "sales_capacity",
    "general_growth",
]

_GOAL_REQUIRED_KEYS: dict[str, tuple[CanonicalFactKey, ...]] = {
    "budget_allocation": (
        CanonicalFactKey.MONTHLY_AD_BUDGET,
        CanonicalFactKey.AVG_ORDER_VALUE,
        CanonicalFactKey.COGS_PER_ORDER,
    ),
    "unit_economics": (
        CanonicalFactKey.AVG_ORDER_VALUE,
        CanonicalFactKey.COGS_PER_ORDER,
        CanonicalFactKey.MONTHLY_AD_BUDGET,
    ),
    "pricing_product_mix": (
        CanonicalFactKey.AVG_ORDER_VALUE,
        CanonicalFactKey.COGS_PER_ORDER,
        CanonicalFactKey.MONTHLY_ORDERS,
    ),
    "inventory_cashflow": (
        CanonicalFactKey.AVAILABLE_WORKING_CAPITAL,
        CanonicalFactKey.COGS_PER_ORDER,
        CanonicalFactKey.MONTHLY_ORDERS,
    ),
    "sales_capacity": (
        CanonicalFactKey.SALES_TEAM_WEEKLY_HOURS,
        CanonicalFactKey.AVG_ORDER_VALUE,
        CanonicalFactKey.MONTHLY_ORDERS,
    ),
    "general_growth": (
        CanonicalFactKey.AVG_ORDER_VALUE,
        CanonicalFactKey.COGS_PER_ORDER,
        CanonicalFactKey.MONTHLY_AD_BUDGET,
    ),
}


class CheckReadinessArgs(AgentToolArgs):
    goal: GoalType = Field(
        default="budget_allocation",
        description="Business decision goal to check required facts against.",
    )
    max_questions: int = Field(default=3, ge=1, le=5)


class CheckReadinessTool(BaseAgentTool):
    name = "check_readiness"
    description = (
        "Check whether the Living Business Profile has all required metrics to solve a "
        "specific decision goal, and return prioritized missing questions if not."
    )
    when_to_use = (
        "Before running financial or optimization tools when you suspect key metrics "
        "may still be missing, so you can ask only the 1-3 highest-leverage questions."
    )
    when_not_to_use = "When all required facts are obviously already present in known_facts."
    args_schema = CheckReadinessArgs

    async def execute(
        self,
        args: CheckReadinessArgs,
        ctx: ToolExecutionContext,
    ) -> AgentToolOutput:
        if args.goal == "budget_allocation":
            missing = missing_facts_for_budget_or(ctx.profile)
        else:
            req_keys = _GOAL_REQUIRED_KEYS.get(args.goal, ())
            missing = [
                k.value
                for k in req_keys
                if (ctx.profile.get_numeric(k) is None or (ctx.profile.get_numeric(k) or 0.0) <= 0)
            ]

        ordered_missing = prioritize_missing_facts(missing)
        suggested_qs = get_next_diagnostic_questions(
            ordered_missing,
            ctx.locale,
            limit=args.max_questions,
            prioritize=True,
        )
        ready = len(ordered_missing) == 0
        if not ready:
            ctx.memory.pending_goal = args.goal
        return AgentToolOutput(
            ok=True,
            status="ok" if ready else "missing_inputs",
            missing_facts=ordered_missing,
            summary={
                "goal": args.goal,
                "ready": ready,
                "missing_count": len(ordered_missing),
                "suggested_questions": [
                    {"key": k, "question": q} for k, q in suggested_qs
                ],
            },
        )
