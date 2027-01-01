"""Meta-cognitive & Conversational Agent Tools (`meta_tools.py`):
`inspect_last_result`, `think_deeper`, and terminal `ask_user`.
"""

from __future__ import annotations

from typing import Literal

from pydantic import Field

from core.contracts.facts import CanonicalFactKey
from core.orchestrator.agent.tools.base import (
    AgentToolArgs,
    AgentToolOutput,
    BaseAgentTool,
    ToolExecutionContext,
)


class InspectLastResultArgs(AgentToolArgs):
    target: Literal[
        "all_or",
        "channel",
        "shadow_prices",
        "relaxation",
        "financial",
        "playbooks",
        "game_theory",
        "team_coordination",
    ] = Field(description="Which slice of the last computed result to inspect.")
    channel_id: str | None = Field(
        default=None,
        description="Channel identifier when target == 'channel' (e.g. 'meta_retargeting').",
    )


class InspectLastResultTool(BaseAgentTool):
    name = "inspect_last_result"
    description = (
        "Inspect specific details (one channel's diminishing returns & allocation, shadow prices, "
        "relaxation details, financial scenarios, or playbooks) from the session's last computed "
        "results without re-running solvers."
    )
    when_to_use = (
        "Whenever the user asks a follow-up question about a previous recommendation "
        "(e.g., 'ليه قللت الريتارجتنج؟', 'what was the shadow price?', 'pessimistic scenario')."
    )
    when_not_to_use = "When no previous result exists yet or when profile facts just changed."
    args_schema = InspectLastResultArgs

    async def execute(
        self,
        args: InspectLastResultArgs,
        ctx: ToolExecutionContext,
    ) -> AgentToolOutput:
        if args.target == "financial":
            if ctx.memory.last_financial_result is None:
                return AgentToolOutput(
                    ok=False,
                    status="missing_inputs",
                    error_message="No previous financial result in session memory.",
                )
            slots = ctx.slots.register_financial(ctx.memory.last_financial_result)
            return AgentToolOutput(ok=True, status="ok", summary={"financial": slots})

        if args.target == "playbooks":
            if not ctx.memory.last_playbooks:
                return AgentToolOutput(
                    ok=False,
                    status="missing_inputs",
                    error_message="No playbooks selected yet in this session.",
                )
            items = []
            for pb in ctx.memory.last_playbooks:
                loc = pb.locales.get(ctx.locale) or next(iter(pb.locales.values()))
                items.append(
                    {
                        "id": pb.id,
                        "title": loc.title,
                        "evidence_status": pb.evidence_status.value,
                        "steps": loc.steps,
                    }
                )
            return AgentToolOutput(ok=True, status="ok", summary={"playbooks": items})

        if args.target == "game_theory":
            if ctx.memory.last_game_result is None:
                return AgentToolOutput(
                    ok=False,
                    status="missing_inputs",
                    error_message="No previous Stackelberg / game-theory result in session memory.",
                )
            game_slots = ctx.slots.register_game_result(ctx.memory.last_game_result)
            return AgentToolOutput(
                ok=True,
                status="ok",
                summary={
                    "competitor": ctx.memory.last_game_result.competitor_label,
                    "game_result": game_slots,
                    "assumptions": ctx.memory.last_game_result.assumptions,
                },
            )

        if args.target == "team_coordination":
            if ctx.memory.last_coordination_result is None:
                return AgentToolOutput(
                    ok=False,
                    status="missing_inputs",
                    error_message=(
                        "No previous Multi-Follower Stackelberg coordination result in memory."
                    ),
                )
            coord_slots = ctx.slots.register_coordination_result(
                ctx.memory.last_coordination_result
            )
            return AgentToolOutput(
                ok=True,
                status="ok",
                summary={
                    "coordination": coord_slots,
                    "assumptions": ctx.memory.last_coordination_result.assumptions,
                },
            )

        or_res = ctx.memory.last_or_result
        if or_res is None:
            return AgentToolOutput(
                ok=False,
                status="missing_inputs",
                error_message="No previous OR optimization result in session memory.",
            )
        or_slots = ctx.slots.register_optimization(or_res)

        if args.target == "channel":
            if not args.channel_id or args.channel_id not in or_slots["allocations"]:
                return AgentToolOutput(
                    ok=False,
                    status="error",
                    error_message=(
                        f"Unknown channel '{args.channel_id}'. "
                        f"Available: {list(or_slots['allocations'].keys())}"
                    ),
                )
            return AgentToolOutput(
                ok=True,
                status="ok",
                summary={
                    "channel_id": args.channel_id,
                    "allocation": or_slots["allocations"][args.channel_id],
                    "binding_shadow_prices": or_slots["binding_shadow_prices"],
                },
            )

        if args.target == "shadow_prices":
            return AgentToolOutput(
                ok=True,
                status="ok",
                summary={"binding_shadow_prices": or_slots["binding_shadow_prices"]},
            )

        if args.target == "relaxation":
            return AgentToolOutput(
                ok=True,
                status="ok",
                summary={
                    "status": or_res.status.value,
                    "relaxation": or_slots.get("relaxation"),
                },
            )

        return AgentToolOutput(ok=True, status="ok", summary={"or_result": or_slots})


class ThinkDeeperArgs(AgentToolArgs):
    focus_question: str = Field(
        min_length=5,
        description=(
            "The exact trade-off, contradiction, or strategic question to think deeply about."
        ),
    )


class ThinkDeeperTool(BaseAgentTool):
    name = "think_deeper"
    description = (
        "Escalate reasoning_effort to 'high' for the next reasoning step when facing a complex "
        "trade-off, infeasible profit target, conflicting facts, or multi-constraint dilemma."
    )
    when_to_use = (
        "Only when the problem genuinely benefits from deeper multi-step reasoning "
        "(infeasible targets, negative margins, conflicting numbers, strategic prioritization)."
    )
    when_not_to_use = "Do NOT call for simple questions, greetings, or straightforward lookups."
    args_schema = ThinkDeeperArgs

    async def execute(
        self,
        args: ThinkDeeperArgs,
        ctx: ToolExecutionContext,
    ) -> AgentToolOutput:
        _ = ctx
        return AgentToolOutput(
            ok=True,
            status="ok",
            escalate_reasoning=True,
            summary={
                "reasoning_effort_upgraded_to": "high",
                "focus_question": args.focus_question,
            },
        )


class AskUserArgs(AgentToolArgs):
    message: str = Field(
        min_length=5,
        description=(
            "Natural, conversational bilingual message acknowledging what the user said and "
            "asking ONLY the 1-2 highest-leverage questions needed right now."
        ),
    )
    awaiting_facts: list[CanonicalFactKey] = Field(
        default_factory=list,
        description="Canonical fact keys expected in the user's reply for next-turn understanding.",
    )
    pending_goal: str | None = Field(
        default=None,
        description="Goal to automatically resume once the user provides the missing facts.",
    )


class AskUserTool(BaseAgentTool):
    name = "ask_user"
    description = (
        "End the current turn by asking the user 1-2 crisp, conversational clarifying questions "
        "and saving which canonical facts Rita is waiting for in session memory."
    )
    when_to_use = (
        "When required business facts are missing or the user's request is ambiguous, and "
        "guessing would violate Rita's zero-hallucination rule."
    )
    when_not_to_use = "When you already have enough verified data to answer or run tools."
    args_schema = AskUserArgs
    is_terminal = True

    async def execute(
        self,
        args: AskUserArgs,
        ctx: ToolExecutionContext,
    ) -> AgentToolOutput:
        keys = [k.value for k in args.awaiting_facts]
        ctx.memory.mark_awaiting(
            questions=[args.message],
            fact_keys=keys,
            goal=args.pending_goal,
        )
        return AgentToolOutput(
            ok=True,
            status="terminal",
            is_terminal=True,
            terminal_response=args.message,
            summary={
                "awaiting_facts": keys,
                "pending_goal": args.pending_goal,
            },
        )
