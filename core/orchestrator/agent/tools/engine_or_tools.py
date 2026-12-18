"""Deterministic Financial Engine & Operations Research Agent Tools (`engine_or_tools.py`).

Enforces Principle #2: the LLM NEVER computes math or guesses optimal allocations.
All math runs through `FinancialEngineProtocol` & `OptimizationRegistry`, with
per-turn caching, ephemeral what-if scenario overrides, and NumberSlot registration.
"""

from __future__ import annotations

from typing import Any

from pydantic import Field

from core.contracts.common import ProvenanceType
from core.contracts.events import (
    EngineResultData,
    EngineResultEvent,
    ORAllocationEventItem,
    ORResultData,
    ORResultEvent,
)
from core.contracts.optimization import (
    OptimizationModelName,
    OptimizationStatus,
    parse_optimization_request,
)
from core.diagnostic.question_bank import get_next_diagnostic_questions, prioritize_missing_facts
from core.orchestrator.agent.memory import compute_facts_hash
from core.orchestrator.agent.tools.base import (
    AgentToolArgs,
    AgentToolOutput,
    BaseAgentTool,
    ToolExecutionContext,
)
from core.orchestrator.tool_bridge import (
    apply_scenario_overrides,
    build_budget_allocation_request,
    build_financial_request,
    missing_facts_for_budget_or,
)

_FINANCIAL_CACHE_KEYS = (
    "avg_order_value",
    "cogs_per_order",
    "monthly_ad_budget",
    "shipping_cost_per_order",
    "cod_fee_per_order",
    "cod_return_rate",
    "return_shipping_loss",
    "fixed_monthly_costs",
    "monthly_orders",
    "repeat_purchase_rate",
    "gross_margin_ratio",
    "blended_cac",
    "monthly_fulfilment_capacity",
    "weekly_fulfilment_capacity",
    "available_working_capital",
    "target_monthly_net_profit",
)

_OR_CACHE_KEYS = _FINANCIAL_CACHE_KEYS


class ComputeUnitEconomicsArgs(AgentToolArgs):
    scenario_overrides: dict[str, float] | None = Field(
        default=None,
        description=(
            "Optional temporary metric overrides for what-if simulation "
            "(e.g. {'monthly_ad_budget': 30000}). Does NOT modify stored profile."
        ),
    )


class ComputeUnitEconomicsTool(BaseAgentTool):
    name = "compute_unit_economics"
    description = (
        "Deterministically compute net margin per order, COD return loss, break-even CPA, "
        "break-even ROAS, monthly net profit, and 3 sensitivity scenarios."
    )
    when_to_use = (
        "Whenever you need verified unit economics, margins, break-even CPA/ROAS, or profit "
        "projections before recommending a decision or answering profitability questions."
    )
    when_not_to_use = (
        "When the user is only greeting, asking a conceptual definition, or asking about an "
        "already-computed result whose inputs have not changed."
    )
    args_schema = ComputeUnitEconomicsArgs

    async def execute(
        self,
        args: ComputeUnitEconomicsArgs,
        ctx: ToolExecutionContext,
    ) -> AgentToolOutput:
        effective_profile = apply_scenario_overrides(ctx.profile, args.scenario_overrides)
        fin_req = build_financial_request(effective_profile)
        if fin_req is None:
            missing = prioritize_missing_facts(missing_facts_for_budget_or(effective_profile))
            qs = get_next_diagnostic_questions(missing, ctx.locale, limit=3, prioritize=True)
            ctx.memory.pending_goal = "unit_economics"
            return AgentToolOutput(
                ok=False,
                status="missing_inputs",
                missing_facts=missing,
                summary={
                    "suggested_questions": [{"key": k, "question": q} for k, q in qs],
                },
            )

        is_ephemeral = bool(args.scenario_overrides)
        cache_hash = compute_facts_hash(
            effective_profile,
            keys=_FINANCIAL_CACHE_KEYS,
            extra={"overrides": args.scenario_overrides or {}},
        )

        if (
            not is_ephemeral
            and ctx.memory.last_financial_result is not None
            and ctx.memory.cached_financial_hash == cache_hash
        ):
            fin_result = ctx.memory.last_financial_result
            cache_hit = True
        else:
            fin_result = ctx.financial_engine.compute(fin_req)
            cache_hit = False
            if not is_ephemeral:
                ctx.memory.last_financial_result = fin_result
                ctx.memory.cached_financial_hash = cache_hash

        prefix = "sim_engine" if is_ephemeral else "engine"
        slots_summary = ctx.slots.register_financial(fin_result, prefix=prefix)

        emitted = []
        if not is_ephemeral:
            emitted.append(
                EngineResultEvent(
                    data=EngineResultData(
                        net_margin_per_order=fin_result.net_margin_per_order,
                        breakeven_cpa=fin_result.breakeven_cpa,
                        breakeven_roas=fin_result.breakeven_roas,
                        monthly_net_profit=fin_result.monthly_net_profit,
                        scenarios=fin_result.scenarios.model_dump(),
                    )
                )
            )

        return AgentToolOutput(
            ok=True,
            status="ok",
            escalate_reasoning=(fin_result.net_margin_per_order <= 0),
            summary={
                "cache_hit": cache_hit,
                "is_what_if": is_ephemeral,
                "metrics": slots_summary,
                "negative_margin_warning": fin_result.net_margin_per_order <= 0,
            },
            emitted_events=emitted,
        )


class RunOptimizationArgs(AgentToolArgs):
    model: str = Field(
        default=OptimizationModelName.BUDGET_ALLOCATION.value,
        description="Approved Operations Research model identifier to solve.",
    )
    scenario_overrides: dict[str, float] | None = Field(
        default=None,
        description="Optional temporary what-if overrides (does NOT overwrite Living Profile).",
    )
    model_payload: dict[str, Any] | None = Field(
        default=None,
        description=(
            "Optional structured request payload for `pricing_product_mix`, `inventory_cashflow`, "
            "or `sales_capacity` models (not needed for `budget_allocation`)."
        ),
    )


class RunOptimizationTool(BaseAgentTool):
    name = "run_optimization"
    description = (
        "Solve a mathematical Operations Research (LP/MILP) optimization model in < 2s "
        "to find the exact optimal allocation, objective uplift, binding constraints "
        "(shadow prices), and elastic infeasibility relaxation when targets are impossible."
    )
    when_to_use = (
        "Whenever the user asks how to allocate budget/resources, maximize profit under "
        "constraints (working capital, fulfilment capacity, target profit), or test optimal "
        "decisions mathematically."
    )
    when_not_to_use = (
        "When core inputs are missing (ask first), or when the user is only asking to explain "
        "a result already computed in this session."
    )
    args_schema = RunOptimizationArgs

    def __init__(self, available_models: list[str] | None = None) -> None:
        self._available_models = available_models or [
            OptimizationModelName.BUDGET_ALLOCATION.value
        ]

    def openai_tool_definition(self) -> dict[str, Any]:
        defn = super().openai_tool_definition()
        props = defn["function"]["parameters"].get("properties", {})
        if "model" in props:
            props["model"]["enum"] = list(self._available_models)
            props["model"]["description"] = (
                "Approved Operations Research model to solve. Currently implemented models: "
                + ", ".join(self._available_models)
            )
        return defn

    async def execute(
        self,
        args: RunOptimizationArgs,
        ctx: ToolExecutionContext,
    ) -> AgentToolOutput:
        if args.model not in self._available_models:
            return AgentToolOutput(
                ok=False,
                status="blocked",
                error_message=(
                    f"Model '{args.model}' is not yet implemented. "
                    f"Available models: {', '.join(self._available_models)}."
                ),
            )

        effective_profile = apply_scenario_overrides(ctx.profile, args.scenario_overrides)
        is_ephemeral = bool(args.scenario_overrides)

        if args.model == OptimizationModelName.BUDGET_ALLOCATION.value:
            # Ensure financial baseline exists for accurate net margin
            fin_req = build_financial_request(effective_profile)
            fin_res = None
            if fin_req is not None:
                fin_res = (
                    ctx.memory.last_financial_result
                    if (not is_ephemeral and ctx.memory.last_financial_result is not None)
                    else ctx.financial_engine.compute(fin_req)
                )
            or_req, missing = build_budget_allocation_request(
                effective_profile, financial_result=fin_res
            )
            if or_req is None:
                ordered = prioritize_missing_facts(missing)
                qs = get_next_diagnostic_questions(ordered, ctx.locale, limit=3, prioritize=True)
                ctx.memory.pending_goal = args.model
                return AgentToolOutput(
                    ok=False,
                    status="missing_inputs",
                    missing_facts=ordered,
                    summary={
                        "suggested_questions": [{"key": k, "question": q} for k, q in qs],
                    },
                )
        else:
            if not args.model_payload:
                return AgentToolOutput(
                    ok=False,
                    status="missing_inputs",
                    error_message=(
                        f"Model '{args.model}' requires structured `model_payload` matching its "
                        "Pydantic contract (offers/SKUs/tasks). Ask the user for those details."
                    ),
                )
            payload = dict(args.model_payload)
            payload.setdefault("business_id", effective_profile.business_id)
            payload.setdefault("currency", effective_profile.currency.value)
            try:
                or_req = parse_optimization_request(OptimizationModelName(args.model), payload)
            except Exception as exc:
                return AgentToolOutput(
                    ok=False,
                    status="blocked",
                    error_message=f"Invalid `model_payload` for '{args.model}': {exc}",
                )

        cache_hash = compute_facts_hash(
            effective_profile,
            keys=_OR_CACHE_KEYS,
            extra={"model": args.model, "overrides": args.scenario_overrides or {}},
        )
        if (
            not is_ephemeral
            and ctx.memory.cached_or_hashes.get(args.model) == cache_hash
            and args.model in ctx.memory.cached_or_results
        ):
            or_result = ctx.memory.cached_or_results[args.model]
            cache_hit = True
        else:
            or_result = ctx.or_registry.solve(OptimizationModelName(args.model), or_req)
            cache_hit = False
            if not is_ephemeral:
                ctx.memory.last_or_result = or_result
                ctx.memory.cached_or_hashes[args.model] = cache_hash
                ctx.memory.cached_or_results[args.model] = or_result
                if ctx.memory.pending_goal == args.model:
                    ctx.memory.pending_goal = None

        prefix = "sim_or" if is_ephemeral else "or"
        or_slots = ctx.slots.register_optimization(or_result, prefix=prefix)
        escalate = or_result.status == OptimizationStatus.INFEASIBLE_RELAXED

        emitted = []
        if not is_ephemeral:
            binding = or_result.binding_constraints[0] if or_result.binding_constraints else None
            emitted.append(
                ORResultEvent(
                    data=ORResultData(
                        model_name=or_result.model_name.value,
                        status=or_result.status.value,
                        objective_uplift_pct=or_result.objective_uplift_pct,
                        baseline_objective=or_result.baseline_objective,
                        optimal_objective=or_result.optimal_objective,
                        allocations=[
                            ORAllocationEventItem(
                                channel=a.channel_id,
                                current=a.current_spend,
                                optimal=a.optimal_spend,
                            )
                            for a in or_result.allocations
                        ],
                        binding_constraint=binding,
                        shadow_prices=[
                            sp.model_dump(mode="json")
                            for sp in or_result.shadow_prices
                            if sp.is_binding
                        ],
                        relaxation_summary=(
                            or_result.relaxation_report.model_dump(mode="json")
                            if or_result.relaxation_report is not None
                            else None
                        ),
                    )
                )
            )

        return AgentToolOutput(
            ok=True,
            status="ok",
            escalate_reasoning=escalate,
            summary={
                "cache_hit": cache_hit,
                "is_what_if": is_ephemeral,
                "result": or_slots,
            },
            emitted_events=emitted,
        )


class CompareScenariosArgs(AgentToolArgs):
    scenario_overrides: dict[str, float] = Field(
        min_length=1,
        description=(
            "Hypothetical metric changes to simulate against the current Living Business Profile "
            "(e.g. {'monthly_ad_budget': 30000} or {'cod_return_rate': 0.12})."
        ),
    )
    scenario_label: str = Field(
        default="what_if",
        description="Short descriptive name for this what-if scenario.",
    )


class CompareScenariosTool(BaseAgentTool):
    name = "compare_scenarios"
    description = (
        "Run a side-by-side deterministic comparison between the current baseline and a "
        "hypothetical 'what-if' scenario WITHOUT modifying the Living Business Profile."
    )
    when_to_use = (
        "Whenever the user asks a 'what-if' question (e.g., 'لو زودت الميزانية لـ 30 ألف؟', "
        "'what if I cut COD returns to 12%?')."
    )
    when_not_to_use = (
        "When the user is actually updating/correcting their real business facts "
        "(use `save_business_facts` instead)."
    )
    args_schema = CompareScenariosArgs

    async def execute(
        self,
        args: CompareScenariosArgs,
        ctx: ToolExecutionContext,
    ) -> AgentToolOutput:
        base_req, missing = build_budget_allocation_request(ctx.profile)
        if base_req is None:
            ordered = prioritize_missing_facts(missing)
            qs = get_next_diagnostic_questions(ordered, ctx.locale, limit=3, prioritize=True)
            return AgentToolOutput(
                ok=False,
                status="missing_inputs",
                missing_facts=ordered,
                summary={"suggested_questions": [{"key": k, "question": q} for k, q in qs]},
            )

        sim_profile = apply_scenario_overrides(ctx.profile, args.scenario_overrides)
        sim_fin_req = build_financial_request(sim_profile)
        sim_fin_res = ctx.financial_engine.compute(sim_fin_req) if sim_fin_req else None
        sim_req, sim_missing = build_budget_allocation_request(
            sim_profile, financial_result=sim_fin_res
        )
        if sim_req is None:
            return AgentToolOutput(
                ok=False,
                status="missing_inputs",
                missing_facts=sim_missing,
                error_message="What-if scenario resulted in invalid or missing required inputs.",
            )

        base_or = (
            ctx.memory.last_or_result
            if ctx.memory.last_or_result is not None
            else ctx.or_registry.solve(OptimizationModelName.BUDGET_ALLOCATION, base_req)
        )
        sim_or = ctx.or_registry.solve(OptimizationModelName.BUDGET_ALLOCATION, sim_req)

        base_slots = ctx.slots.register_optimization(base_or, prefix="base_or")
        sim_slots = ctx.slots.register_optimization(sim_or, prefix="sim_or")
        delta_profit = round(sim_or.optimal_objective - base_or.optimal_objective, 2)
        cur = sim_or.currency.value
        sign = "+" if delta_profit >= 0 else ""
        delta_slot = ctx.slots.register(
            slot_id="compare.optimal_profit_delta",
            value=delta_profit,
            display=f"{sign}{delta_profit:,.2f} {cur}",
            provenance=ProvenanceType.OPTIMIZED,
            pool_key="or:compare_optimal_profit_delta",
        )

        return AgentToolOutput(
            ok=True,
            status="ok",
            escalate_reasoning=(sim_or.status == OptimizationStatus.INFEASIBLE_RELAXED),
            summary={
                "scenario_label": args.scenario_label,
                "overrides": args.scenario_overrides,
                "baseline_optimal_profit": base_slots["optimal_profit"],
                "scenario_optimal_profit": sim_slots["optimal_profit"],
                "optimal_profit_delta": {
                    "slot": f"[[{delta_slot.slot_id}]]",
                    "display": delta_slot.display,
                },
                "scenario_status": sim_or.status.value,
                "scenario_allocations": sim_slots["allocations"],
                "scenario_binding_constraints": sim_slots["binding_shadow_prices"],
                "scenario_relaxation": sim_slots.get("relaxation"),
            },
        )
