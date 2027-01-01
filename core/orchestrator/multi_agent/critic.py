"""Critic Reflection & Trust Gate Agent (`core/orchestrator/multi_agent/critic.py`).

Combines two verification layers before any draft reaches the user:
  1. **Deterministic Numeric & Binding-Constraint Gate (`TrustVerifierProtocol`)** — fast,
     zero-token check catching any invented number, unresolved `[[slot_id]]`, or direct
     contradiction against binding OR constraints.
  2. **LLM Strategic Reflection Pass (optional, enabled by default when specialists ran)** —
     checks language consistency, strategic alignment with OR & Game-Theory findings, and
     assumption transparency (e.g. disclosing benchmark elasticities in Stackelberg results).
"""

from __future__ import annotations

import json
import re
from typing import Any

from core.contracts.common import Locale
from core.contracts.playbooks_and_trust import TrustVerificationReport
from core.contracts.protocols import AgentLLMProtocol, TrustVerifierProtocol
from core.orchestrator.agent.tools.base import ToolExecutionContext
from core.orchestrator.multi_agent.handoff import CriticVerdict
from core.orchestrator.multi_agent.specs import CRITIC_SYSTEM_PROMPT

_JSON_BLOCK_RE = re.compile(r"\{[\s\S]*\}")


class CriticAgent:
    """7th agent in Rita's multi-agent architecture: deterministic + LLM quality gate."""

    def __init__(
        self,
        *,
        trust_verifier: TrustVerifierProtocol,
        llm: AgentLLMProtocol | None = None,
        enable_llm_review: bool = True,
    ) -> None:
        self.trust_verifier = trust_verifier
        self.llm = llm
        self.enable_llm_review = enable_llm_review

    def verify_deterministic(
        self,
        *,
        rendered_text: str,
        unknown_slots: list[str],
        ctx: ToolExecutionContext,
    ) -> TrustVerificationReport:
        """Run programmatic numeric grounding + unknown-slot + binding-constraint check."""
        pool = ctx.slots.to_verified_number_pool()
        binding = (
            ctx.memory.last_or_result.binding_constraints
            if ctx.memory.last_or_result is not None
            else []
        )
        report = self.trust_verifier.verify_text(
            response_text=rendered_text,
            verified_number_pool=pool,
            binding_constraints=binding,
        )
        if unknown_slots:
            issues = list(report.critic_issues)
            issues.append(f"Unknown slot placeholders emitted: {', '.join(unknown_slots)}")
            reason_parts = [p for p in (report.rejection_reason, issues[-1]) if p]
            report = report.model_copy(
                update={
                    "passed": False,
                    "critic_passed": False,
                    "critic_issues": issues,
                    "rejection_reason": " | ".join(reason_parts),
                }
            )

        # Deterministic Minimax safety contradiction check when team Stackelberg ran
        coord = ctx.memory.last_coordination_result
        if coord is not None and not coord.minimax_audit.safety_passed:
            low = rendered_text.lower()
            false_safety_phrases = (
                "zero risk",
                "guaranteed profit in all scenarios",
                "risk-free",
                "مفيش أي مخاطرة",
                "بدون أي مخاطرة",
                "ربح مضمون في كل الأحوال",
            )
            if any(p in low or p in rendered_text for p in false_safety_phrases):
                mm_issue = (
                    "Minimax safety conflict: draft claims zero/guaranteed risk while LP Minimax "
                    f"worst-case profit under '{coord.minimax_audit.selected_policy_worst_state}' "
                    f"is negative ({coord.minimax_audit.selected_policy_worst_case_profit:,.2f})."
                )
                issues = [*report.critic_issues, mm_issue]
                reason_parts = [p for p in (report.rejection_reason, mm_issue) if p]
                report = report.model_copy(
                    update={
                        "passed": False,
                        "critic_passed": False,
                        "critic_issues": issues,
                        "rejection_reason": " | ".join(reason_parts),
                    }
                )
        return report

    async def review(
        self,
        *,
        rendered_text: str,
        unknown_slots: list[str],
        ctx: ToolExecutionContext,
        specialists_invoked: list[str],
        locale: Locale,
    ) -> tuple[TrustVerificationReport, CriticVerdict]:
        """Run deterministic trust verification, followed by LLM Critic review when appropriate."""
        report = self.verify_deterministic(
            rendered_text=rendered_text,
            unknown_slots=unknown_slots,
            ctx=ctx,
        )
        if not (report.passed and report.critic_passed):
            verdict = CriticVerdict(
                approved=False,
                deterministic_passed=False,
                llm_reviewed=False,
                issues=list(report.critic_issues)
                or ([report.rejection_reason] if report.rejection_reason else []),
                feedback=report.rejection_reason or "Unverified numeric claim detected.",
            )
            return report, verdict

        # Fast path: greetings / zero-delegation turns (and no coordination run) -> approve fast
        has_coord = ctx.memory.last_coordination_result is not None
        if not self.enable_llm_review or self.llm is None or (
            not specialists_invoked and not has_coord
        ):
            return report, CriticVerdict(
                approved=True,
                deterministic_passed=True,
                llm_reviewed=False,
            )

        coord = ctx.memory.last_coordination_result
        review_context: dict[str, Any] = {
            "locale": locale.value,
            "user_message": ctx.sanitized_message,
            "specialists_invoked": specialists_invoked,
            "binding_constraints": (
                ctx.memory.last_or_result.binding_constraints
                if ctx.memory.last_or_result is not None
                else []
            ),
            "or_status": (
                ctx.memory.last_or_result.status.value
                if ctx.memory.last_or_result is not None
                else None
            ),
            "game_theory_used": ctx.memory.last_game_result is not None or has_coord,
            "game_theory_assumptions": (
                ctx.memory.last_game_result.assumptions
                if ctx.memory.last_game_result is not None
                else []
            ),
            "multi_follower_stackelberg": (
                {
                    "optimal_leader_policy": coord.optimal_leader_policy,
                    "equilibrium_type": coord.equilibrium_type,
                    "follower_actions": {
                        f.agent_role: f.chosen_action for f in coord.follower_responses
                    },
                    "minimax_worst_case_profit": (
                        coord.minimax_audit.selected_policy_worst_case_profit
                    ),
                    "minimax_worst_state": coord.minimax_audit.selected_policy_worst_state,
                    "minimax_safety_passed": coord.minimax_audit.safety_passed,
                }
                if coord is not None
                else None
            ),
            "draft_response": rendered_text,
        }

        try:
            resp = await self.llm.chat_with_tools(
                messages=[
                    {"role": "system", "content": CRITIC_SYSTEM_PROMPT},
                    {
                        "role": "user",
                        "content": json.dumps(review_context, ensure_ascii=False),
                    },
                ],
                tools=None,
                reasoning_effort="low",
                locale=locale,
            )
        except Exception:
            # Never block a deterministically verified answer due to a transient Critic LLM error
            return report, CriticVerdict(
                approved=True,
                deterministic_passed=True,
                llm_reviewed=False,
            )

        parsed = self._parse_verdict_json(resp.content)
        if parsed is None:
            return report, CriticVerdict(
                approved=True,
                deterministic_passed=True,
                llm_reviewed=True,
                prompt_tokens=resp.prompt_tokens,
                completion_tokens=resp.completion_tokens,
                cached_tokens=resp.cached_tokens,
                reasoning_tokens=resp.reasoning_tokens,
            )

        approved = bool(parsed.get("approved", True))
        issues = [str(x) for x in parsed.get("issues", []) if str(x).strip()]
        feedback = str(parsed.get("feedback", "")).strip()
        if not approved and not feedback and issues:
            feedback = " | ".join(issues)

        if not approved:
            all_issues = list(report.critic_issues) + issues
            reason_parts = [p for p in (report.rejection_reason, feedback) if p]
            report = report.model_copy(
                update={
                    "passed": False,
                    "critic_passed": False,
                    "critic_issues": all_issues,
                    "rejection_reason": " | ".join(reason_parts),
                }
            )

        return report, CriticVerdict(
            approved=approved,
            deterministic_passed=True,
            llm_reviewed=True,
            issues=issues,
            feedback=feedback,
            prompt_tokens=resp.prompt_tokens,
            completion_tokens=resp.completion_tokens,
            cached_tokens=resp.cached_tokens,
            reasoning_tokens=resp.reasoning_tokens,
        )

    @staticmethod
    def _parse_verdict_json(raw: str) -> dict[str, Any] | None:
        text = raw.strip()
        if not text:
            return None
        match = _JSON_BLOCK_RE.search(text)
        if not match:
            return None
        try:
            obj = json.loads(match.group(0))
            return obj if isinstance(obj, dict) else None
        except json.JSONDecodeError:
            return None
