"""Playbooks, Cached Market Research & Sales Data Analysis Tools (`knowledge_tools.py`)."""

from __future__ import annotations

import asyncio
import re
from typing import Any

from pydantic import Field

from core.contracts.common import ProvenanceType
from core.contracts.events import (
    PlanPlaybookSummary,
    PlanReadyData,
    PlanReadyEvent,
    ProfileFactPatchItem,
    ProfilePatchData,
    ProfilePatchEvent,
)
from core.contracts.research import ResearchRequest
from core.orchestrator.agent.tools.base import (
    AgentToolArgs,
    AgentToolOutput,
    BaseAgentTool,
    ToolExecutionContext,
)


class FindPlaybooksArgs(AgentToolArgs):
    limit: int = Field(default=2, ge=1, le=5)


class FindPlaybooksTool(BaseAgentTool):
    name = "find_playbooks"
    description = (
        "Hard-filter bilingual execution playbooks strictly matching the business's "
        "(niche, stage, bottleneck). If a matching playbook requires missing facts, "
        "returns explicit follow-up questions instead of guessing."
    )
    when_to_use = (
        "When building an actionable step-by-step growth/execution plan after diagnosing "
        "the business's bottleneck."
    )
    when_not_to_use = (
        "For greetings, pure conceptual definitions, or before knowing the basic bottleneck."
    )
    args_schema = FindPlaybooksArgs

    async def execute(
        self,
        args: FindPlaybooksArgs,
        ctx: ToolExecutionContext,
    ) -> AgentToolOutput:
        selection = ctx.playbook_selector.select(profile=ctx.profile, limit=args.limit)
        ctx.memory.last_playbook_selection = selection
        ctx.memory.last_playbooks = selection.selected

        # Register any numbers inside playbook steps into the verified number pool
        playbook_pool: dict[str, float] = {}
        pb_summaries_llm: list[dict[str, Any]] = []
        pb_summaries_sse: list[PlanPlaybookSummary] = []

        for pb in selection.selected:
            loc = pb.locales.get(ctx.locale) or next(iter(pb.locales.values()))
            for s_idx, step_text in enumerate(loc.steps):
                for m_idx, m in enumerate(re.finditer(r"\d+(?:\.\d+)?", step_text)):
                    playbook_pool[f"playbook:{pb.id}:{s_idx}:{m_idx}"] = float(m.group(0))
            pb_summaries_llm.append(
                {
                    "id": pb.id,
                    "title": loc.title,
                    "evidence_status": pb.evidence_status.value,
                    "steps": loc.steps,
                }
            )
            pb_summaries_sse.append(
                PlanPlaybookSummary(
                    playbook_id=pb.id,
                    title=loc.title,
                    evidence_status=pb.evidence_status.value,
                    steps=loc.steps,
                )
            )
        ctx.slots.add_raw_pool_entries(playbook_pool)

        follow_ups = [
            {"key": q.fact_key, "question": q.question.for_locale(ctx.locale)}
            for q in selection.follow_up_questions
        ]
        plan_event = PlanReadyEvent(
            data=PlanReadyData(
                playbooks=pb_summaries_sse,
                missing_required_facts=selection.missing_required_facts,
                research_bundle_id=(
                    ctx.memory.last_research_bundle.bundle_id
                    if ctx.memory.last_research_bundle is not None
                    else None
                ),
            )
        )
        status_val = (
            "ok"
            if selection.selected or not selection.missing_required_facts
            else "missing_inputs"
        )
        return AgentToolOutput(
            ok=True,
            status=status_val,
            missing_facts=selection.missing_required_facts,
            summary={
                "selected_playbooks": pb_summaries_llm,
                "blocked_playbook_ids": selection.blocked_playbook_ids,
                "follow_up_questions": follow_ups,
            },
            emitted_events=[plan_event],
        )


class GetMarketResearchArgs(AgentToolArgs):
    market: str = Field(default="EG", description="ISO country/market code (e.g. EG, SA, AE, US).")
    trigger_background_if_missing: bool = Field(
        default=True,
        description="Schedule non-blocking background web research if niche cache is empty.",
    )


class GetMarketResearchTool(BaseAgentTool):
    name = "get_market_research"
    description = (
        "O(1) non-blocking lookup of cached, dated market research findings for the "
        "business's niche and market. Optionally kicks off background research on cache miss."
    )
    when_to_use = (
        "When market benchmarks, seasonal trends, or niche context would strengthen a "
        "strategic recommendation."
    )
    when_not_to_use = (
        "Do not expect live web scraping in the interactive turn; it only reads cache and "
        "triggers background updates."
    )
    args_schema = GetMarketResearchArgs

    async def execute(
        self,
        args: GetMarketResearchArgs,
        ctx: ToolExecutionContext,
    ) -> AgentToolOutput:
        bundle = ctx.researcher.get_cached_bundle(niche=ctx.profile.niche, market=args.market)
        if bundle is not None:
            ctx.memory.last_research_bundle = bundle
            ctx.slots.register_research(bundle)
            return AgentToolOutput(
                ok=True,
                status="ok",
                summary={
                    "cache_hit": True,
                    "bundle_id": bundle.bundle_id,
                    "niche": bundle.niche,
                    "market": bundle.market,
                    "findings": [
                        {
                            "claim": f.claim,
                            "source_title": f.source_title,
                            "source_url": f.source_url,
                            "source_date": f.source_date.isoformat(),
                        }
                        for f in bundle.findings[:5]
                    ],
                },
            )

        scheduled = False
        if args.trigger_background_if_missing:
            req = ResearchRequest(
                niche=ctx.profile.niche,
                market=args.market,
                query_topics=[f"{ctx.profile.niche} benchmarks {args.market}"],
            )
            if ctx.background_task_spawner is not None:
                ctx.background_task_spawner(ctx.researcher.run_background_research(req))
                scheduled = True
            else:
                try:
                    loop = asyncio.get_running_loop()
                    task = loop.create_task(ctx.researcher.run_background_research(req))
                    task.add_done_callback(lambda t: t.exception() if not t.cancelled() else None)
                    scheduled = True
                except RuntimeError:
                    scheduled = False

        return AgentToolOutput(
            ok=True,
            status="ok",
            summary={
                "cache_hit": False,
                "background_research_scheduled": scheduled,
                "note": (
                    "No cached niche research yet; background research queued for future turns. "
                    "Do NOT invent market statistics."
                ),
            },
        )


class AnalyzeSalesFileArgs(AgentToolArgs):
    niche: str | None = Field(
        default=None,
        description="Optional niche override for benchmark matching (defaults to profile niche).",
    )


class AnalyzeSalesFileTool(BaseAgentTool):
    name = "analyze_sales_file"
    description = (
        "Analyze an uploaded CSV/Excel sales dataset via Polars, drop PII columns automatically, "
        "compute verified AOV, COD return rate, monthly orders, per-SKU contribution margins, "
        "and persist extracted facts into the Living Business Profile."
    )
    when_to_use = "Whenever the user has attached/uploaded a CSV or Excel sales file in this turn."
    when_not_to_use = "When no sales file was uploaded."
    args_schema = AnalyzeSalesFileArgs

    async def execute(
        self,
        args: AnalyzeSalesFileArgs,
        ctx: ToolExecutionContext,
    ) -> AgentToolOutput:
        if ctx.data_analyzer is None:
            return AgentToolOutput(
                ok=False,
                status="blocked",
                error_message="Sales data analyzer is not configured.",
            )
        if not ctx.uploaded_file_bytes or not ctx.uploaded_filename:
            return AgentToolOutput(
                ok=False,
                status="missing_inputs",
                error_message="No CSV/Excel file was uploaded in this turn.",
            )

        analysis = ctx.data_analyzer.analyze_sales_file(
            file_bytes=ctx.uploaded_file_bytes,
            filename=ctx.uploaded_filename,
            business_id=ctx.profile.business_id,
            niche=args.niche or ctx.profile.niche,
        )
        if analysis.facts:
            ctx.profile = ctx.profile.upsert_facts(analysis.facts)
            await ctx.profile_repo.upsert_facts(
                ctx.profile.business_id,
                list(ctx.profile.facts.values()),
            )
            stage, bottleneck = ctx.extractor.classify_business(ctx.profile)
            ctx.profile = ctx.profile.model_copy(
                update={"stage": stage, "bottleneck": bottleneck}
            )
            ctx.profile_changed = True
            ctx.memory.invalidate_caches()
            ctx.memory.clear_pending_questions()

        slots_summary = ctx.slots.register_profile(ctx.profile)
        top_skus: list[dict[str, Any]] = []
        for idx, sku in enumerate(analysis.sku_margins[:5]):
            sid = f"data.sku_{idx}.margin"
            margin_disp = f"{sku.contribution_margin_per_unit:,.2f} {ctx.profile.currency.value}"
            ctx.slots.register(
                slot_id=sid,
                value=sku.contribution_margin_per_unit,
                display=margin_disp,
                provenance=ProvenanceType.COMPUTED,
                pool_key=f"engine:sku_margin_{sku.sku}",
            )
            top_skus.append(
                {
                    "sku": sku.sku,
                    "units_sold": sku.units_sold,
                    "margin_per_unit": {
                        "slot": f"[[{sid}]]",
                        "display": margin_disp,
                    },
                }
            )

        emitted = []
        if analysis.facts:
            emitted.append(
                ProfilePatchEvent(
                    data=ProfilePatchData(
                        facts_updated=[
                            ProfileFactPatchItem(
                                key=f.key,
                                value=ctx.profile.facts[f.key].value,
                                currency=ctx.profile.facts[f.key].currency,
                                type=ctx.profile.facts[f.key].provenance_type,
                                version=ctx.profile.facts[f.key].version,
                            )
                            for f in analysis.facts
                        ]
                    )
                )
            )

        return AgentToolOutput(
            ok=True,
            status="ok",
            summary={
                "filename": ctx.uploaded_filename,
                "rows_analyzed": analysis.rows_processed,
                "pii_columns_dropped": analysis.pii_columns_dropped,
                "extracted_facts": {
                    f.key: slots_summary[f.key]
                    for f in analysis.facts
                    if f.key in slots_summary
                },
                "top_skus": top_skus,
                "stage": ctx.profile.stage.value,
                "bottleneck": ctx.profile.bottleneck.value,
            },
            emitted_events=emitted,
        )
