"""Bounded Conversational Memory & Deterministic Result Cache (`core/orchestrator/agent/memory.py`).

Keeps token usage O(1) regardless of conversation length:
  - `recent_turns`: bounded sliding window (last N turns, default 4).
  - `pending_questions` & `pending_goal`: tracks what Rita asked so terse replies
    like "450" or "اه" are immediately understood in the next turn.
  - `last_financial_result` / `last_or_result` / `last_playbooks` / `last_research`:
    enables follow-up questions ("ليه قللت الريتارجتنج؟") without recomputing.
  - `tool_result_cache`: hashes relevant profile facts so identical engine/OR calls
    return in 0ms; fact updates invalidate stale entries automatically.
"""

from __future__ import annotations

import hashlib
import json
from typing import Any

from pydantic import BaseModel, Field

from core.contracts.facts import BusinessProfileSnapshot
from core.contracts.financial import FinancialComputeResult
from core.contracts.game_theory import (
    CompetitivePricingResult,
    MultiFollowerStackelbergResult,
)
from core.contracts.optimization import OptimizationResult
from core.contracts.playbooks_and_trust import Playbook, PlaybookSelectionResult
from core.contracts.research import ResearchBundle

DEFAULT_MAX_RECENT_TURNS = 4


class ConversationTurn(BaseModel):
    """Single sanitized user <-> Rita exchange."""

    user: str
    assistant: str
    tools_used: list[str] = Field(default_factory=list)


class AgentMemory(BaseModel):
    """Compact per-session working memory persisted across turns via LangGraph checkpointer."""

    recent_turns: list[ConversationTurn] = Field(default_factory=list)
    rolling_summary: str = ""
    pending_questions: list[str] = Field(default_factory=list)
    awaiting_fact_keys: list[str] = Field(default_factory=list)
    pending_goal: str | None = None
    last_financial_result: FinancialComputeResult | None = None
    last_or_result: OptimizationResult | None = None
    last_game_result: CompetitivePricingResult | None = None
    last_coordination_result: MultiFollowerStackelbergResult | None = None
    last_playbook_selection: PlaybookSelectionResult | None = None
    last_playbooks: list[Playbook] = Field(default_factory=list)
    last_research_bundle: ResearchBundle | None = None
    cached_financial_hash: str | None = None
    cached_or_hashes: dict[str, str] = Field(default_factory=dict)
    cached_or_results: dict[str, OptimizationResult] = Field(default_factory=dict)

    def record_turn(
        self,
        *,
        user_message: str,
        assistant_message: str,
        tools_used: list[str] | None = None,
        max_turns: int = DEFAULT_MAX_RECENT_TURNS,
    ) -> None:
        """Append a turn and fold overflowing turns into a compact rolling summary."""
        self.recent_turns.append(
            ConversationTurn(
                user=user_message[:600],
                assistant=assistant_message[:1200],
                tools_used=list(tools_used or []),
            )
        )
        while len(self.recent_turns) > max_turns:
            dropped = self.recent_turns.pop(0)
            snippet = f"User: {dropped.user[:140]} -> Rita: {dropped.assistant[:180]}"
            if self.rolling_summary:
                self.rolling_summary = f"{self.rolling_summary}\n{snippet}"[-1200:]
            else:
                self.rolling_summary = snippet

    def mark_awaiting(
        self,
        *,
        questions: list[str],
        fact_keys: list[str] | None = None,
        goal: str | None = None,
    ) -> None:
        self.pending_questions = list(questions)
        self.awaiting_fact_keys = list(fact_keys or [])
        if goal is not None:
            self.pending_goal = goal

    def clear_pending_questions(self) -> None:
        self.pending_questions = []
        self.awaiting_fact_keys = []

    def invalidate_caches(self) -> None:
        """Invalidate deterministic engine/OR caches when profile facts change."""
        self.cached_financial_hash = None
        self.cached_or_hashes.clear()
        self.cached_or_results.clear()

    def compact_context_dict(self, profile: BusinessProfileSnapshot) -> dict[str, Any]:
        """Serialize a compact (~250-450 token) snapshot for the LLM prompt."""
        facts_compact = {
            k: f"{v.value} ({v.unit.value})" for k, v in sorted(profile.facts.items())
        }
        last_or_brief: dict[str, Any] | None = None
        if self.last_or_result is not None:
            last_or_brief = {
                "model": self.last_or_result.model_name.value,
                "status": self.last_or_result.status.value,
                "channels": [a.channel_id for a in self.last_or_result.allocations],
                "binding_constraints": self.last_or_result.binding_constraints,
            }
        last_game_brief: dict[str, Any] | None = None
        if self.last_game_result is not None:
            last_game_brief = {
                "model": self.last_game_result.model,
                "competitor": self.last_game_result.competitor_label,
                "active_constraints": self.last_game_result.active_constraints,
            }
        last_coord_brief: dict[str, Any] | None = None
        if self.last_coordination_result is not None:
            last_coord_brief = {
                "model": self.last_coordination_result.model,
                "optimal_leader_policy": self.last_coordination_result.optimal_leader_policy,
                "equilibrium_type": self.last_coordination_result.equilibrium_type,
                "minimax_safety_passed": self.last_coordination_result.minimax_audit.safety_passed,
            }
        return {
            "business": {
                "niche": profile.niche,
                "currency": profile.currency.value,
                "locale": profile.locale.value,
                "stage": profile.stage.value,
                "bottleneck": profile.bottleneck.value,
                "known_facts": facts_compact,
            },
            "pending_goal": self.pending_goal,
            "awaiting_fact_keys": self.awaiting_fact_keys,
            "pending_questions": self.pending_questions,
            "has_last_financial": self.last_financial_result is not None,
            "last_or_summary": last_or_brief,
            "last_game_summary": last_game_brief,
            "last_coordination_summary": last_coord_brief,
            "rolling_summary": self.rolling_summary or None,
        }


def compute_facts_hash(
    profile: BusinessProfileSnapshot,
    *,
    keys: tuple[str, ...] | None = None,
    extra: dict[str, Any] | None = None,
) -> str:
    """Deterministic SHA-256 fingerprint of relevant profile facts + overrides."""
    fact_subset: dict[str, Any] = {}
    target_keys = keys or tuple(sorted(profile.facts.keys()))
    for k in target_keys:
        fact = profile.facts.get(k)
        if fact is not None:
            fact_subset[k] = fact.value
    payload = {
        "currency": profile.currency.value,
        "facts": fact_subset,
        "extra": extra or {},
    }
    raw = json.dumps(payload, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]
