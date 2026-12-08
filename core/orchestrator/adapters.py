"""Default offline / deterministic Protocol adapters for local dev & CI testing.

These lightweight adapters allow `core/orchestrator` to run end-to-end immediately
without external API keys or Postgres setup. Inject each teammate's production
module into `OrchestratorDependencies` as PRs land.
"""

from __future__ import annotations

import re
from collections.abc import AsyncIterator
from typing import TypeVar

from pydantic import BaseModel

from core.contracts.common import (
    BilingualText,
    Bottleneck,
    BusinessStage,
    FactUnit,
    Locale,
    ProvenanceType,
)
from core.contracts.facts import BusinessProfileSnapshot, CanonicalFactKey, Fact
from core.contracts.financial import FinancialComputeRequest, FinancialComputeResult
from core.contracts.playbooks_and_trust import (
    NumericClaim,
    PlaybookSelectionResult,
    TrustVerificationReport,
)
from core.contracts.research import ResearchBundle, ResearchRequest
from core.orchestrator.tool_bridge import compute_baseline_financials

TModel = TypeVar("TModel", bound=BaseModel)

_ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")
_PHONE_RE = re.compile(r"(?:\+?\d[\d\s\-]{8,14}\d)")
_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_ARABIC_CHAR_RE = re.compile(r"[\u0600-\u06FF]")
_NUMBER_RE = re.compile(
    r"(?<![A-Za-z0-9_])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(%?)"
)
_LIST_ORDINAL_LINE_RE = re.compile(r"^\s*\d+\.\s+")


def detect_locale(text: str, fallback: Locale = Locale.EN) -> Locale:
    """Detect Arabic vs English from user message content."""
    if _ARABIC_CHAR_RE.search(text):
        return Locale.AR
    return fallback if not text.strip() else Locale.EN


class InMemoryProfileRepository:
    """Offline fallback for `ProfileRepositoryProtocol` (replaced by خيري's Postgres repo)."""

    def __init__(self) -> None:
        self._store: dict[str, BusinessProfileSnapshot] = {}

    async def get_snapshot(self, business_id: str) -> BusinessProfileSnapshot | None:
        return self._store.get(business_id)

    async def upsert_facts(
        self,
        business_id: str,
        facts: list[Fact],
    ) -> BusinessProfileSnapshot:
        existing = self._store.get(business_id) or BusinessProfileSnapshot(business_id=business_id)
        updated = existing.upsert_facts(facts)
        self._store[business_id] = updated
        return updated


class DeterministicLocalGateway:
    """Offline `LLMGatewayProtocol` adapter with baseline PII scrubbing."""

    def scrub_pii(self, text: str) -> str:
        masked = _EMAIL_RE.sub("[REDACTED_EMAIL]", text)
        return _PHONE_RE.sub("[REDACTED_PHONE]", masked)

    async def complete_structured(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        response_model: type[TModel],
        locale: Locale = Locale.EN,
    ) -> TModel:
        raise NotImplementedError(
            "DeterministicLocalGateway does not call an external LLM. "
            "Inject `core.gateway.LiteLLMGateway` for live structured extraction."
        )

    async def stream_text(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        locale: Locale = Locale.EN,
    ) -> AsyncIterator[str]:
        words = user_prompt.split(" ")
        for idx in range(0, len(words), 12):
            chunk = " ".join(words[idx : idx + 12])
            if idx + 12 < len(words):
                chunk += " "
            yield chunk


class RuleBasedDiagnosticExtractor:
    """Lightweight bilingual regex fact extractor (fallback before خيري's `core/diagnostic`)."""

    _PATTERNS: tuple[tuple[CanonicalFactKey, FactUnit, re.Pattern[str]], ...] = (
        (
            CanonicalFactKey.MONTHLY_AD_BUDGET,
            FactUnit.CURRENCY,
            re.compile(
                r"(?:budget|ad\s*spend|ميزاني[ةه]|مصروف\s*اعلانات|إعلانات)"
                r"[^\d]{0,20}(\d+(?:,\d{3})*(?:\.\d+)?)",
                re.IGNORECASE,
            ),
        ),
        (
            CanonicalFactKey.AVG_ORDER_VALUE,
            FactUnit.CURRENCY,
            re.compile(
                r"(?:aov|avg\s*order|average\s*order|متوسط\s*(?:الطلب|الأوردر|السلة)|سعر\s*الطلب)"
                r"[^\d]{0,20}(\d+(?:,\d{3})*(?:\.\d+)?)",
                re.IGNORECASE,
            ),
        ),
        (
            CanonicalFactKey.COGS_PER_ORDER,
            FactUnit.CURRENCY,
            re.compile(
                r"(?:cogs|product\s*cost|تكلف[ةه]\s*(?:البضاع[ةه]|المنتج|الطلب))"
                r"[^\d]{0,20}(\d+(?:,\d{3})*(?:\.\d+)?)",
                re.IGNORECASE,
            ),
        ),
        (
            CanonicalFactKey.SHIPPING_COST_PER_ORDER,
            FactUnit.CURRENCY,
            re.compile(
                r"(?:shipping|الشحن|شحن)[^\d]{0,20}(\d+(?:,\d{3})*(?:\.\d+)?)",
                re.IGNORECASE,
            ),
        ),
        (
            CanonicalFactKey.COD_RETURN_RATE,
            FactUnit.RATIO,
            re.compile(
                r"(?:return\s*rate|returns|مرتجعات|نسب[ةه]\s*المرتجع)[^\d]{0,20}(\d+(?:\.\d+)?)\s*%?",
                re.IGNORECASE,
            ),
        ),
        (
            CanonicalFactKey.MONTHLY_ORDERS,
            FactUnit.COUNT,
            re.compile(
                r"(?:monthly\s*orders|orders/month|طلبات\s*شهري[ةه]|عدد\s*الطلبات)"
                r"[^\d]{0,20}(\d+(?:,\d{3})*)",
                re.IGNORECASE,
            ),
        ),
        (
            CanonicalFactKey.WEEKLY_FULFILMENT_CAPACITY,
            FactUnit.COUNT,
            re.compile(
                r"(?:weekly\s*capacity|orders/week|طاق[ةه]\s*(?:اسبوعي[ةه]|أسبوعي[ةه])|"
                r"طلب\s*في\s*الاسبوع)[^\d]{0,20}(\d+(?:,\d{3})*)",
                re.IGNORECASE,
            ),
        ),
        (
            CanonicalFactKey.MONTHLY_FULFILMENT_CAPACITY,
            FactUnit.COUNT,
            re.compile(
                r"(?:monthly\s*capacity|fulfilment\s*limit|طاق[ةه]\s*(?:التجهيز|الشحن|شهري[ةه]))"
                r"[^\d]{0,20}(\d+(?:,\d{3})*)",
                re.IGNORECASE,
            ),
        ),
        (
            CanonicalFactKey.AVAILABLE_WORKING_CAPITAL,
            FactUnit.CURRENCY,
            re.compile(
                r"(?:working\s*capital|cash\s*limit|سيول[ةه]|رأس\s*المال)"
                r"[^\d]{0,20}(\d+(?:,\d{3})*(?:\.\d+)?)",
                re.IGNORECASE,
            ),
        ),
        (
            CanonicalFactKey.TARGET_MONTHLY_NET_PROFIT,
            FactUnit.CURRENCY,
            re.compile(
                r"(?:target\s*(?:net\s*)?profit|profit\s*goal|هدف\s*(?:الربح|ربح)|"
                r"عايز\s*اكسب|عايز\s*أكسب)[^\d]{0,20}(\d+(?:,\d{3})*(?:\.\d+)?)",
                re.IGNORECASE,
            ),
        ),
    )

    async def extract_facts(
        self,
        *,
        user_message: str,
        profile: BusinessProfileSnapshot,
        locale: Locale,
    ) -> list[Fact]:
        normalized = user_message.translate(_ARABIC_DIGITS)
        extracted: list[Fact] = []
        for key, unit, pattern in self._PATTERNS:
            match = pattern.search(normalized)
            if not match:
                continue
            raw_num = float(match.group(1).replace(",", ""))
            if unit == FactUnit.RATIO and raw_num > 1.0:
                raw_num = round(raw_num / 100.0, 6)
            if unit == FactUnit.RATIO and not (0.0 <= raw_num <= 1.0):
                continue
            extracted.append(
                Fact(
                    business_id=profile.business_id,
                    key=key.value,
                    value=raw_num,
                    unit=unit,
                    currency=profile.currency if unit == FactUnit.CURRENCY else None,
                    provenance_type=ProvenanceType.USER_DATA,
                    source_ref=f"Session user message ({locale.value})",
                    confidence=0.9,
                )
            )
        return extracted

    def classify_business(
        self,
        profile: BusinessProfileSnapshot,
    ) -> tuple[BusinessStage, Bottleneck]:
        orders = profile.get_numeric(CanonicalFactKey.MONTHLY_ORDERS, 0.0) or 0.0
        if orders <= 0:
            stage = profile.stage
        elif orders < 50:
            stage = BusinessStage.FIRST_CUSTOMERS
        elif orders < 500:
            stage = BusinessStage.GROWTH
        else:
            stage = BusinessStage.SCALE

        return_rate = profile.get_numeric(CanonicalFactKey.COD_RETURN_RATE, 0.0) or 0.0
        if return_rate >= 0.18:
            bottleneck = Bottleneck.HIGH_RETURN_RATE
        elif profile.get_numeric(CanonicalFactKey.AVAILABLE_WORKING_CAPITAL) is not None:
            bottleneck = Bottleneck.CASHFLOW_CRUNCH
        elif (
            profile.get_numeric(CanonicalFactKey.MONTHLY_FULFILMENT_CAPACITY) is not None
            or profile.get_numeric(CanonicalFactKey.WEEKLY_FULFILMENT_CAPACITY) is not None
        ):
            bottleneck = Bottleneck.CAPACITY_LIMIT
        else:
            bottleneck = Bottleneck.LOW_NET_MARGIN
        return stage, bottleneck


class BasicNumericTrustVerifier:
    """Deterministic numeric grounding & Critic fallback (replaced by أمير's `core/trust`)."""

    def verify_text(
        self,
        *,
        response_text: str,
        verified_number_pool: dict[str, float],
        tolerance_ratio: float = 0.015,
        binding_constraints: list[str] | None = None,
    ) -> TrustVerificationReport:
        _ = binding_constraints
        normalized = response_text.translate(_ARABIC_DIGITS)
        claims: list[NumericClaim] = []
        provenance_tags: dict[str, ProvenanceType] = {}

        for line in normalized.splitlines():
            clean_line = _LIST_ORDINAL_LINE_RE.sub("", line)
            clean_line = re.sub(r"\b3-Step\b", "", clean_line, flags=re.IGNORECASE)
            clean_line = clean_line.replace("(3 خطوات)", "")
            clean_line = re.sub(r"`[^`]+`", "", clean_line)

            for match in _NUMBER_RE.finditer(clean_line):
                raw_num = match.group(1)
                pct_suffix = match.group(2)
                parsed = float(raw_num.replace(",", ""))
                matched_src = self._find_match(parsed, verified_number_pool, tolerance_ratio)
                if matched_src is None and pct_suffix == "%":
                    matched_src = self._find_match(
                        parsed / 100.0, verified_number_pool, tolerance_ratio
                    )
                prov = self._source_to_provenance(matched_src) if matched_src else None
                raw_token = f"{raw_num}{pct_suffix}"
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
        passed = unverified_count == 0
        reason = (
            None
            if passed
            else (
                "Unverified numbers detected: "
                + ", ".join(c.raw_text for c in claims if not c.matched)
            )
        )
        return TrustVerificationReport(
            passed=passed,
            verified_numbers=verified_count,
            unverified_numbers=unverified_count,
            badges_attached=True,
            claims=claims,
            provenance_tags=provenance_tags,
            critic_passed=True,
            critic_issues=[],
            rejection_reason=reason,
        )

    @staticmethod
    def _source_to_provenance(source: str) -> ProvenanceType:
        if source.startswith("or:"):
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


class DefaultFinancialEngineAdapter:
    """Fallback deterministic financial engine until `core/engine` plugs in."""

    def compute(self, request: FinancialComputeRequest) -> FinancialComputeResult:
        return compute_baseline_financials(request)


class EmptyPlaybookSelector:
    """Fallback playbook selector until جشوا's `core/playbooks` plugs in."""

    def select(
        self,
        *,
        profile: BusinessProfileSnapshot,
        limit: int = 2,
    ) -> PlaybookSelectionResult:
        _ = (profile, limit)
        return PlaybookSelectionResult()


class NoOpResearcherAdapter:
    """Fallback non-blocking researcher cache until جشوا's `core/research` plugs in."""

    def get_cached_bundle(self, *, niche: str, market: str = "EG") -> ResearchBundle | None:
        _ = (niche, market)
        return None

    async def run_background_research(self, request: ResearchRequest) -> ResearchBundle:
        raise NotImplementedError(
            "NoOpResearcherAdapter does not run live research. "
            "Inject `core.research.BackgroundResearcherAgent`."
        )


def format_missing_fact_question(key: str) -> BilingualText:
    """Fallback bilingual question when a playbook requires a missing fact."""
    return BilingualText(
        en=f"Could you share your `{key}` so we can verify the recommended playbook?",
        ar=f"ممكن تشاركنا قيمة `{key}` عشان نقدر نطبّق خطة العمل بدقة بدون تخمين؟",
    )
