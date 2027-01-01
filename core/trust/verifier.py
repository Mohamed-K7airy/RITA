"""Deterministic Numeric Verifier, Provenance Tagger & Critic Pass (`core/trust/verifier.py`).

Owner: أمير (`core/trust` + `evals`).
Implements `TrustVerifierProtocol` from `core/contracts/protocols.py`.
Zero dependency on `core/orchestrator` (strict one-way DAG).
"""

from __future__ import annotations

import re

from core.contracts.common import ProvenanceType
from core.contracts.playbooks_and_trust import NumericClaim, TrustVerificationReport

_ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
_NUMBER_RE = re.compile(
    r"(?<![A-Za-z0-9_])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)"
    r"(%|(?<![\s])[kKmM](?![A-Za-z0-9_])|\s+(?:ألف|الف|الاف|آلاف|مليون)(?![\u0600-\u06FF]))?",
)
_ARABIC_PHRASE_NUMBERS: tuple[tuple[re.Pattern[str], float], ...] = (
    (re.compile(r"\b(?:نص|نصف)\s+مليون\b"), 500_000.0),
    (re.compile(r"\bربع\s+مليون\b"), 250_000.0),
)
_MULTIPLIERS: dict[str, float] = {
    "k": 1_000.0,
    "m": 1_000_000.0,
    "ألف": 1_000.0,
    "الف": 1_000.0,
    "الاف": 1_000.0,
    "آلاف": 1_000.0,
    "مليون": 1_000_000.0,
}
_LIST_ORDINAL_LINE_RE = re.compile(r"^\s*\d+\.\s+")


class DeterministicTrustVerifier:
    """Numeric verifier + provenance tagger + Critic pass implementing `TrustVerifierProtocol`.

    Supports Western & Arabic-Indic digits, shorthand magnitudes (`1.5K`, `2M`,
    `20 ألف`, `نص مليون`), percentage-to-ratio matching, provenance tagging, and
    deterministic Critic checks against binding OR constraints.
    """

    def verify_text(
        self,
        *,
        response_text: str,
        verified_number_pool: dict[str, float],
        tolerance_ratio: float = 0.015,
        binding_constraints: list[str] | None = None,
    ) -> TrustVerificationReport:
        normalized = response_text.translate(_ARABIC_DIGITS)
        claims: list[NumericClaim] = []
        provenance_tags: dict[str, ProvenanceType] = {}

        for line in normalized.splitlines():
            clean_line = _LIST_ORDINAL_LINE_RE.sub("", line)
            clean_line = re.sub(r"\b3-Step\b", "", clean_line, flags=re.IGNORECASE)
            clean_line = clean_line.replace("(3 خطوات)", "")
            clean_line = re.sub(r"`[^`]+`", "", clean_line)

            for phrase_re, phrase_val in _ARABIC_PHRASE_NUMBERS:
                for phrase_match in phrase_re.finditer(clean_line):
                    raw_token = phrase_match.group(0)
                    matched_src = self._find_match(
                        phrase_val, verified_number_pool, tolerance_ratio
                    )
                    prov = self._source_to_provenance(matched_src) if matched_src else None
                    if prov is not None:
                        provenance_tags[raw_token] = prov
                    claims.append(
                        NumericClaim(
                            raw_text=raw_token,
                            parsed_value=phrase_val,
                            matched=matched_src is not None,
                            matched_source=matched_src,
                            provenance_type=prov,
                        )
                    )

            for match in _NUMBER_RE.finditer(clean_line):
                raw_num = match.group(1)
                raw_suffix = match.group(2) or ""
                suffix_clean = raw_suffix.strip()
                pct_suffix = "%" if suffix_clean == "%" else ""
                multiplier = _MULTIPLIERS.get(suffix_clean.lower(), 1.0)
                parsed = float(raw_num.replace(",", "")) * multiplier
                matched_src = self._find_match(parsed, verified_number_pool, tolerance_ratio)
                if matched_src is None and pct_suffix == "%":
                    matched_src = self._find_match(
                        parsed / 100.0, verified_number_pool, tolerance_ratio
                    )
                prov = self._source_to_provenance(matched_src) if matched_src else None
                raw_token = f"{raw_num}{raw_suffix}"
                if prov is not None:
                    provenance_tags[raw_token] = prov
                claims.append(
                    NumericClaim(
                        raw_text=raw_token,
                        parsed_value=parsed,
                        matched=matched_src is not None,
                        matched_source=matched_src,
                        provenance_type=prov,
                    )
                )

        verified_count = sum(1 for c in claims if c.matched)
        unverified_count = len(claims) - verified_count
        critic_issues = self.run_critic_pass(
            response_text=response_text,
            binding_constraints=binding_constraints or [],
            verified_number_pool=verified_number_pool,
        )
        critic_passed = len(critic_issues) == 0
        passed = (unverified_count == 0) and critic_passed

        reasons: list[str] = []
        if unverified_count > 0:
            reasons.append(
                "Unverified numbers detected: "
                + ", ".join(c.raw_text for c in claims if not c.matched)
            )
        if critic_issues:
            reasons.extend(critic_issues)

        return TrustVerificationReport(
            passed=passed,
            verified_numbers=verified_count,
            unverified_numbers=unverified_count,
            badges_attached=True,
            claims=claims,
            provenance_tags=provenance_tags,
            critic_passed=critic_passed,
            critic_issues=critic_issues,
            rejection_reason=" | ".join(reasons) if reasons else None,
        )

    @staticmethod
    def run_critic_pass(
        *,
        response_text: str,
        binding_constraints: list[str],
        verified_number_pool: dict[str, float] | None = None,
    ) -> list[str]:
        """Deterministic Critic checks catching logical contradictions vs binding OR limits."""
        issues: list[str] = []
        low = response_text.lower()
        if (
            "monthly_fulfilment_capacity_orders" in binding_constraints
            and "total_budget_max" not in binding_constraints
            and ("double your ad budget" in low or "ضاعف ميزانية الإعلانات" in response_text)
        ):
            issues.append(
                "Critic conflict: recommends scaling ad budget while fulfilment capacity "
                "is the binding bottleneck."
            )
        if (
            "working_capital_limit" in binding_constraints
            and (
                "scale ad spend aggressively" in low
                or "ضاعف ميزانية الإعلانات" in response_text
            )
        ):
            issues.append(
                "Critic conflict: recommends aggressive ad spend expansion while working capital "
                "is the binding bottleneck."
            )
        net_margin = (verified_number_pool or {}).get("engine:net_margin_per_order")
        if (
            net_margin is not None
            and net_margin < 0
            and (
                "strong positive unit margin" in low
                or "هامش ربح قوي لكل طلب" in response_text
            )
        ):
            issues.append(
                "Critic conflict: claims positive unit margin while computed net_margin_per_order "
                "is negative."
            )
        return issues

    @staticmethod
    def _source_to_provenance(source: str) -> ProvenanceType:
        if source.startswith("or:") or source.startswith("game:"):
            return ProvenanceType.OPTIMIZED
        if source.startswith("engine:"):
            return ProvenanceType.COMPUTED
        if source.startswith("sourced:") or source.startswith("playbook:"):
            return ProvenanceType.SOURCED
        if source.startswith("profile:"):
            return ProvenanceType.USER_DATA
        return ProvenanceType.COMPUTED

    @staticmethod
    def _find_match(
        value: float,
        pool: dict[str, float],
        tolerance_ratio: float,
    ) -> str | None:
        if abs(value - 1.0) <= 1e-9:
            return "unit:marginal_step"
        for src, ref in pool.items():
            ref_abs = abs(ref)
            allowed_err = max(0.02, ref_abs * tolerance_ratio)
            if abs(value - ref_abs) <= allowed_err or abs(value - ref) <= allowed_err:
                return src
        return None
