"""Verified Number Slots & Streaming Slot Renderer (`core/orchestrator/agent/slots.py`).

Prevents numeric hallucinations by design: deterministic tools register every
computed/optimized/profile number under a semantic slot ID (e.g. `or.uplift_pct`,
`alloc.meta_retargeting.optimal`). The LLM emits `[[slot_id]]` placeholders, and
`SlotStreamRenderer` substitutes formatted verified values on the fly while streaming.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from core.contracts.common import Currency, FactUnit, ProvenanceType
from core.contracts.facts import BusinessProfileSnapshot
from core.contracts.financial import FinancialComputeResult
from core.contracts.game_theory import (
    CompetitivePricingResult,
    MultiFollowerStackelbergResult,
)
from core.contracts.optimization import OptimizationResult
from core.contracts.research import ResearchBundle

_SLOT_RE = re.compile(r"\[\[([a-zA-Z0-9_.\-]+)\]\]")


@dataclass(frozen=True)
class NumberSlot:
    """Single verified numeric slot registered by a deterministic tool or profile."""

    slot_id: str
    value: float
    display: str
    provenance: ProvenanceType
    pool_key: str


class NumberSlotRegistry:
    """Session-turn registry mapping semantic slot IDs -> verified formatted numbers."""

    def __init__(self) -> None:
        self._slots: dict[str, NumberSlot] = {}
        self._extra_pool: dict[str, float] = {}

    def register(
        self,
        *,
        slot_id: str,
        value: float,
        display: str,
        provenance: ProvenanceType,
        pool_key: str | None = None,
    ) -> NumberSlot:
        slot = NumberSlot(
            slot_id=slot_id,
            value=float(value),
            display=display,
            provenance=provenance,
            pool_key=pool_key or f"{provenance.value}:{slot_id}",
        )
        self._slots[slot_id] = slot
        return slot

    def get(self, slot_id: str) -> NumberSlot | None:
        return self._slots.get(slot_id)

    def all_slots(self) -> dict[str, NumberSlot]:
        return dict(self._slots)

    def add_raw_pool_entries(self, entries: dict[str, float]) -> None:
        self._extra_pool.update(entries)

    def register_profile(self, profile: BusinessProfileSnapshot) -> dict[str, dict[str, str]]:
        """Register all numeric profile facts as `profile.<key>` slots."""
        cur = profile.currency.value
        summary: dict[str, dict[str, str]] = {}
        for key, fact in profile.facts.items():
            if not isinstance(fact.value, (int, float)):
                continue
            val = float(fact.value)
            slot_id = f"profile.{key}"
            if fact.unit == FactUnit.RATIO:
                disp = f"{val * 100:.1f}%"
            elif fact.unit == FactUnit.CURRENCY:
                disp = f"{val:,.2f} {cur}"
            elif fact.unit == FactUnit.COUNT:
                disp = f"{val:,.0f}" if abs(val - round(val)) < 1e-6 else f"{val:,.2f}"
            else:
                disp = f"{val:,.2f}"
            self.register(
                slot_id=slot_id,
                value=val,
                display=disp,
                provenance=fact.provenance_type,
                pool_key=f"profile:{key}",
            )
            if fact.unit == FactUnit.RATIO:
                self._extra_pool[f"profile:{key}_pct"] = round(val * 100.0, 6)
            summary[key] = {"slot": f"[[{slot_id}]]", "display": disp}
        return summary

    def register_financial(
        self,
        result: FinancialComputeResult,
        *,
        prefix: str = "engine",
    ) -> dict[str, dict[str, str]]:
        """Register unit-economics metrics & 3 scenarios under `<prefix>.*`."""
        cur = result.currency.value
        items: list[tuple[str, float, str]] = [
            (
                "net_margin_per_order",
                result.net_margin_per_order,
                f"{result.net_margin_per_order:,.2f} {cur}",
            ),
            (
                "cod_return_loss_per_order",
                result.cod_return_loss_per_order,
                f"{result.cod_return_loss_per_order:,.2f} {cur}",
            ),
            ("breakeven_cpa", result.breakeven_cpa, f"{result.breakeven_cpa:,.2f} {cur}"),
            ("breakeven_roas", result.breakeven_roas, f"{result.breakeven_roas:.2f}x"),
            (
                "monthly_net_profit",
                result.monthly_net_profit,
                f"{result.monthly_net_profit:,.2f} {cur}",
            ),
            (
                "scenario_pessimistic",
                result.scenarios.pessimistic,
                f"{result.scenarios.pessimistic:,.2f} {cur}",
            ),
            ("scenario_base", result.scenarios.base, f"{result.scenarios.base:,.2f} {cur}"),
            (
                "scenario_optimistic",
                result.scenarios.optimistic,
                f"{result.scenarios.optimistic:,.2f} {cur}",
            ),
        ]
        if prefix == "engine":
            self._extra_pool.update(result.verified_number_pool())
        else:
            for key, val in result.verified_number_pool().items():
                short = key.removeprefix("engine:")
                self._extra_pool[f"engine:{prefix}_{short}"] = val

        if result.engine_version:
            items.extend(
                [
                    (
                        "monthly_revenue",
                        result.monthly_revenue,
                        f"{result.monthly_revenue:,.2f} {cur}",
                    ),
                    (
                        "delivered_orders",
                        result.delivered_orders,
                        f"{result.delivered_orders:,.2f}",
                    ),
                    (
                        "contribution_margin_per_order",
                        result.contribution_margin_per_order,
                        f"{result.contribution_margin_per_order:,.2f} {cur}",
                    ),
                    (
                        "monthly_contribution_margin",
                        result.monthly_contribution_margin,
                        f"{result.monthly_contribution_margin:,.2f} {cur}",
                    ),
                ]
            )

        optional_items: list[tuple[str, float | None, str]] = [
            (
                "breakeven_orders",
                result.breakeven_orders,
                f"{result.breakeven_orders:,.2f}" if result.breakeven_orders is not None else "",
            ),
            (
                "breakeven_revenue",
                result.breakeven_revenue,
                f"{result.breakeven_revenue:,.2f} {cur}"
                if result.breakeven_revenue is not None
                else "",
            ),
            (
                "orders_to_target",
                result.orders_to_target,
                f"{result.orders_to_target:,.2f}" if result.orders_to_target is not None else "",
            ),
            ("ltv", result.ltv, f"{result.ltv:,.2f} {cur}" if result.ltv is not None else ""),
            (
                "ltv_to_cac",
                result.ltv_to_cac,
                f"{result.ltv_to_cac:.2f}x" if result.ltv_to_cac is not None else "",
            ),
            (
                "cac_payback_orders",
                result.cac_payback_orders,
                f"{result.cac_payback_orders:,.2f}"
                if result.cac_payback_orders is not None
                else "",
            ),
            (
                "runway_months",
                result.runway_months,
                f"{result.runway_months:,.2f}" if result.runway_months is not None else "",
            ),
            (
                "capacity_utilisation",
                result.capacity_utilisation,
                f"{result.capacity_utilisation * 100:.1f}%"
                if result.capacity_utilisation is not None
                else "",
            ),
        ]
        for field_name, opt_val, disp in optional_items:
            if opt_val is not None:
                items.append((field_name, opt_val, disp))

        summary: dict[str, dict[str, str]] = {}
        for field_name, val, disp in items:
            sid = f"{prefix}.{field_name}"
            pool_k = (
                f"engine:{field_name}"
                if prefix == "engine"
                else f"engine:{prefix}_{field_name}"
            )
            self.register(
                slot_id=sid,
                value=val,
                display=disp,
                provenance=ProvenanceType.COMPUTED,
                pool_key=pool_k,
            )
            summary[field_name] = {"slot": f"[[{sid}]]", "display": disp}
        return summary

    def register_optimization(
        self,
        result: OptimizationResult,
        *,
        prefix: str = "or",
    ) -> dict[str, Any]:
        """Register optimal objective, uplift, channel allocations, shadow prices & relaxations."""
        cur = result.currency.value
        self._extra_pool.update(result.verified_number_pool())

        def _reg(sub: str, val: float, disp: str) -> dict[str, str]:
            sid = f"{prefix}.{sub}"
            pool_k = f"or:{sub}" if prefix == "or" else f"or:{prefix}_{sub}"
            self.register(
                slot_id=sid,
                value=val,
                display=disp,
                provenance=ProvenanceType.OPTIMIZED,
                pool_key=pool_k,
            )
            return {"slot": f"[[{sid}]]", "display": disp}

        out: dict[str, Any] = {
            "model_name": result.model_name.value,
            "status": result.status.value,
            "baseline_profit": _reg(
                "baseline_profit",
                result.baseline_objective,
                f"{result.baseline_objective:,.2f} {cur}",
            ),
            "optimal_profit": _reg(
                "optimal_profit",
                result.optimal_objective,
                f"{result.optimal_objective:,.2f} {cur}",
            ),
            "uplift": _reg(
                "uplift",
                result.objective_uplift,
                f"{result.objective_uplift:,.2f} {cur}",
            ),
            "uplift_pct": _reg(
                "uplift_pct",
                result.objective_uplift_pct,
                f"{result.objective_uplift_pct:.2f}%",
            ),
            "allocations": {},
            "binding_shadow_prices": [],
        }

        for alloc in result.allocations:
            cid = alloc.channel_id
            sign = "+" if alloc.delta_spend >= 0 else ""
            out["allocations"][cid] = {
                "current": _reg(
                    f"alloc.{cid}.current",
                    alloc.current_spend,
                    f"{alloc.current_spend:,.2f} {cur}",
                ),
                "optimal": _reg(
                    f"alloc.{cid}.optimal",
                    alloc.optimal_spend,
                    f"{alloc.optimal_spend:,.2f} {cur}",
                ),
                "delta": _reg(
                    f"alloc.{cid}.delta",
                    alloc.delta_spend,
                    f"{sign}{alloc.delta_spend:,.2f} {cur}",
                ),
                "expected_orders": _reg(
                    f"alloc.{cid}.orders",
                    alloc.expected_orders_optimal,
                    f"{alloc.expected_orders_optimal:,.1f}",
                ),
            }

        for sp in result.shadow_prices:
            if not sp.is_binding:
                continue
            cname = sp.constraint_name
            out["binding_shadow_prices"].append(
                {
                    "constraint": cname,
                    "dual_value": _reg(
                        f"shadow.{cname}",
                        sp.dual_value,
                        f"{sp.dual_value:,.2f} {cur}",
                    ),
                    "unit_en": sp.unit_description.en,
                    "unit_ar": sp.unit_description.ar,
                }
            )

        if result.relaxation_report is not None:
            rel_items: list[dict[str, Any]] = []
            for rel in result.relaxation_report.relaxations:
                cname = rel.constraint_name
                rel_items.append(
                    {
                        "constraint": cname,
                        "current_limit": _reg(
                            f"relax.{cname}.current",
                            rel.current_limit,
                            f"{rel.current_limit:,.2f}",
                        ),
                        "suggested_new_limit": _reg(
                            f"relax.{cname}.suggested",
                            rel.suggested_new_limit,
                            f"{rel.suggested_new_limit:,.2f}",
                        ),
                        "required_relaxation": _reg(
                            f"relax.{cname}.delta",
                            rel.required_relaxation,
                            f"{rel.required_relaxation:,.2f}",
                        ),
                        "explanation_en": rel.explanation.en,
                        "explanation_ar": rel.explanation.ar,
                    }
                )
            out["relaxation"] = {
                "reason_en": result.relaxation_report.reason.en,
                "reason_ar": result.relaxation_report.reason.ar,
                "items": rel_items,
            }

        return out

    def register_game_result(
        self,
        result: CompetitivePricingResult,
        *,
        prefix: str = "game",
    ) -> dict[str, Any]:
        """Register Stackelberg / Bertrand-Nash competitive pricing outputs as `[[game.*]]`."""
        cur = result.currency.value
        self._extra_pool.update(result.verified_number_pool())

        def _money(v: float) -> str:
            return f"{v:,.2f} {cur}"

        def _reg(sub: str, val: float, disp: str, prov: ProvenanceType) -> dict[str, str]:
            sid = f"{prefix}.{sub}"
            self.register(
                slot_id=sid,
                value=val,
                display=disp,
                provenance=prov,
                pool_key=f"game:{prefix}_{sub}",
            )
            return {"slot": f"[[{sid}]]", "display": disp}

        opt, est = ProvenanceType.OPTIMIZED, ProvenanceType.ESTIMATED
        out: dict[str, Any] = {}
        for label, outcome, prov in (
            ("baseline", result.baseline, ProvenanceType.COMPUTED),
            ("stackelberg", result.stackelberg, opt),
            ("nash", result.bertrand_nash, est),
            ("naive", result.naive_plan, est),
        ):
            out[label] = {
                "our_price": _reg(
                    f"{label}.leader_price",
                    outcome.leader.price,
                    _money(outcome.leader.price),
                    prov,
                ),
                "our_units": _reg(
                    f"{label}.leader_units",
                    outcome.leader.units,
                    f"{outcome.leader.units:,.1f}",
                    prov,
                ),
                "our_profit": _reg(
                    f"{label}.leader_profit",
                    outcome.leader.profit,
                    _money(outcome.leader.profit),
                    prov,
                ),
                "competitor_price": _reg(
                    f"{label}.follower_price",
                    outcome.follower.price,
                    _money(outcome.follower.price),
                    est,
                ),
                "competitor_units": _reg(
                    f"{label}.follower_units",
                    outcome.follower.units,
                    f"{outcome.follower.units:,.1f}",
                    est,
                ),
            }
        out["naive"]["assumed_profit_if_no_reaction"] = _reg(
            "naive.assumed_profit",
            result.naive_assumed_leader_profit,
            _money(result.naive_assumed_leader_profit),
            est,
        )

        def _signed_pct(v: float) -> str:
            return f"{'+' if v >= 0 else ''}{v:.2f}%"

        def _signed_money(v: float) -> str:
            return f"{'+' if v >= 0 else ''}{v:,.2f} {cur}"

        out["our_price_change_pct"] = _reg(
            "leader_price_change_pct",
            result.leader_price_change_pct,
            _signed_pct(result.leader_price_change_pct),
            opt,
        )
        out["competitor_price_change_pct"] = _reg(
            "follower_price_change_pct",
            result.follower_price_change_pct,
            _signed_pct(result.follower_price_change_pct),
            est,
        )
        out["profit_uplift"] = _reg(
            "profit_uplift",
            result.leader_profit_uplift,
            _signed_money(result.leader_profit_uplift),
            opt,
        )
        out["profit_uplift_pct"] = _reg(
            "profit_uplift_pct",
            result.leader_profit_uplift_pct,
            _signed_pct(result.leader_profit_uplift_pct),
            opt,
        )
        out["value_of_anticipation"] = _reg(
            "value_of_anticipation",
            result.value_of_anticipation,
            _signed_money(result.value_of_anticipation),
            est,
        )
        out["first_mover_advantage"] = _reg(
            "first_mover_advantage",
            result.first_mover_advantage,
            _signed_money(result.first_mover_advantage),
            est,
        )
        out["competitor_reaction_slope"] = _reg(
            "reaction_slope",
            result.follower_reaction_slope,
            f"{result.follower_reaction_slope:.3f}",
            est,
        )
        out["sensitivity"] = [
            {
                "own_price_elasticity": _reg(
                    f"sensitivity.{idx}.elasticity",
                    pt.own_price_elasticity,
                    f"{pt.own_price_elasticity:.2f}",
                    est,
                ),
                "our_price": _reg(
                    f"sensitivity.{idx}.leader_price",
                    pt.leader_price,
                    _money(pt.leader_price),
                    est,
                ),
                "our_profit": _reg(
                    f"sensitivity.{idx}.leader_profit",
                    pt.leader_profit,
                    _money(pt.leader_profit),
                    est,
                ),
            }
            for idx, pt in enumerate(result.sensitivity)
        ]
        return out

    def register_coordination_result(
        self,
        result: MultiFollowerStackelbergResult,
        *,
        prefix: str = "coord",
    ) -> dict[str, Any]:
        """Register Multi-Follower Stackelberg + Minimax audit outputs as `[[coord.*]]` slots."""
        cur = result.currency.value
        self._extra_pool.update(result.verified_number_pool())

        def _money(v: float) -> str:
            return f"{v:,.2f} {cur}"

        def _signed_money(v: float) -> str:
            return f"{'+' if v >= 0 else ''}{v:,.2f} {cur}"

        def _signed_pct(v: float) -> str:
            return f"{'+' if v >= 0 else ''}{v:.2f}%"

        def _reg(sub: str, val: float, disp: str, prov: ProvenanceType) -> dict[str, str]:
            sid = f"{prefix}.{sub}"
            self.register(
                slot_id=sid,
                value=val,
                display=disp,
                provenance=prov,
                pool_key=f"game:{prefix}_{sub}",
            )
            return {"slot": f"[[{sid}]]", "display": disp}

        opt, est = ProvenanceType.OPTIMIZED, ProvenanceType.ESTIMATED
        followers_out: dict[str, Any] = {}
        for fr in result.follower_responses:
            followers_out[fr.agent_role] = {
                "chosen_action": fr.chosen_action,
                "action_probabilities": fr.action_probabilities,
                "payoff": _reg(
                    f"follower.{fr.agent_role}.payoff",
                    fr.payoff,
                    _money(fr.payoff),
                    opt,
                ),
            }

        mm = result.minimax_audit
        return {
            "model": result.model,
            "leader_role": result.leader_role,
            "optimal_leader_policy": result.optimal_leader_policy,
            "equilibrium_type": result.equilibrium_type,
            "optimal_leader_payoff": _reg(
                "leader_payoff",
                result.optimal_leader_payoff,
                _money(result.optimal_leader_payoff),
                opt,
            ),
            "baseline_profit": _reg(
                "baseline_profit",
                result.baseline_monthly_profit,
                _money(result.baseline_monthly_profit),
                ProvenanceType.COMPUTED,
            ),
            "coordinated_profit": _reg(
                "coordinated_profit",
                result.coordinated_monthly_profit,
                _money(result.coordinated_monthly_profit),
                opt,
            ),
            "profit_uplift": _reg(
                "profit_uplift",
                result.coordination_profit_uplift,
                _signed_money(result.coordination_profit_uplift),
                opt,
            ),
            "profit_uplift_pct": _reg(
                "profit_uplift_pct",
                result.coordination_profit_uplift_pct,
                _signed_pct(result.coordination_profit_uplift_pct),
                opt,
            ),
            "follower_responses": followers_out,
            "minimax_audit": {
                "worst_case_profit": _reg(
                    "minimax.worst_case_profit",
                    mm.selected_policy_worst_case_profit,
                    _money(mm.selected_policy_worst_case_profit),
                    est,
                ),
                "worst_state": mm.selected_policy_worst_state,
                "pure_minimax_policy": mm.pure_minimax_policy,
                "pure_security_value": _reg(
                    "minimax.pure_security_value",
                    mm.pure_minimax_security_value,
                    _money(mm.pure_minimax_security_value),
                    est,
                ),
                "mixed_security_value": _reg(
                    "minimax.mixed_security_value",
                    mm.mixed_minimax_security_value,
                    _money(mm.mixed_minimax_security_value),
                    est,
                ),
                "safety_passed": mm.safety_passed,
            },
            "backward_induction_branches": [
                {
                    "leader_policy": b.leader_policy,
                    "equilibrium_type": b.equilibrium_type,
                    "num_pure_nash": b.num_pure_nash_equilibria,
                    "leader_payoff": _reg(
                        f"branch.{b.leader_policy}.leader_payoff",
                        b.leader_payoff,
                        _money(b.leader_payoff),
                        est,
                    ),
                    "projected_profit": _reg(
                        f"branch.{b.leader_policy}.profit",
                        b.projected_monthly_profit,
                        _money(b.projected_monthly_profit),
                        est,
                    ),
                }
                for b in result.backward_induction_tree
            ],
        }

    def register_research(self, bundle: ResearchBundle) -> None:
        self._extra_pool.update(bundle.verified_number_pool())

    def to_verified_number_pool(self) -> dict[str, float]:
        """Build the complete verified numeric pool for `TrustVerifierProtocol.verify_text`."""
        pool = dict(self._extra_pool)
        for slot in self._slots.values():
            pool[slot.pool_key] = slot.value
            if slot.display.endswith("%"):
                pool[f"{slot.pool_key}_ratio"] = round(slot.value / 100.0, 6)
        return pool

    def render_text(self, text: str) -> tuple[str, list[str]]:
        """Replace all `[[slot_id]]` tokens with verified displays.

        Returns `(rendered_text, unknown_slot_ids)`.
        """
        unknown: list[str] = []

        def _replace(match: re.Match[str]) -> str:
            sid = match.group(1)
            slot = self._slots.get(sid)
            if slot is None:
                unknown.append(sid)
                return match.group(0)
            return slot.display

        return _SLOT_RE.sub(_replace, text), unknown


class SlotStreamRenderer:
    """Incremental streaming renderer that resolves `[[slot_id]]` across chunk boundaries."""

    def __init__(self, registry: NumberSlotRegistry) -> None:
        self._registry = registry
        self._buffer = ""
        self.unknown_slots: list[str] = []
        self.resolved_slots: list[str] = []

    def feed(self, chunk: str) -> str:
        """Feed a new token delta and return the safe rendered prefix ready to emit."""
        if not chunk:
            return ""
        self._buffer += chunk
        output_parts: list[str] = []

        while self._buffer:
            open_idx = self._buffer.find("[[")
            if open_idx == -1:
                # Hold a trailing single '[' in case the next chunk starts with '['
                if self._buffer.endswith("["):
                    output_parts.append(self._buffer[:-1])
                    self._buffer = "["
                else:
                    output_parts.append(self._buffer)
                    self._buffer = ""
                break

            if open_idx > 0:
                output_parts.append(self._buffer[:open_idx])
                self._buffer = self._buffer[open_idx:]

            close_idx = self._buffer.find("]]", 2)
            if close_idx == -1:
                # Safety valve: if buffer grows too long without closing ']]', flush as literal
                if len(self._buffer) > 80:
                    output_parts.append(self._buffer[:2])
                    self._buffer = self._buffer[2:]
                    continue
                break

            slot_id = self._buffer[2:close_idx].strip()
            self._buffer = self._buffer[close_idx + 2 :]
            slot = self._registry.get(slot_id)
            if slot is not None:
                self.resolved_slots.append(slot_id)
                output_parts.append(slot.display)
            else:
                self.unknown_slots.append(slot_id)
                output_parts.append(f"[[{slot_id}]]")

        return "".join(output_parts)

    def flush(self) -> str:
        """Flush any remaining buffered text at stream completion."""
        if not self._buffer:
            return ""
        rem = self._buffer
        self._buffer = ""
        rendered, unknown = self._registry.render_text(rem)
        self.unknown_slots.extend(unknown)
        return rendered


def format_currency(value: float, currency: Currency) -> str:
    return f"{value:,.2f} {currency.value}"
