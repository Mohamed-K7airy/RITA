"""Bilingual Diagnostic & Fact Extraction (`core/diagnostic/extractor.py` — Owner: محمد خيري).

Implements `DiagnosticExtractorProtocol` from `core/contracts/protocols.py`.
Hybrid architecture:
  1. When `gateway` is provided, uses `gateway.complete_structured(...)` with a strict
     Pydantic schema tied to `CanonicalFactKey` and verbatim `evidence_quote` grounding.
  2. Always validates & normalizes against `FACT_KEY_REGISTRY` (ratios in `[0.0, 1.0]`,
     no fabricated values) and falls back cleanly to enhanced bilingual EN/Egyptian-Arabic
     regex extraction when offline or if the LLM gateway fails.

Zero dependency on `core/orchestrator` (strict one-way architecture DAG).
"""

from __future__ import annotations

import logging
import re

from pydantic import BaseModel, Field

from core.contracts.common import Bottleneck, BusinessStage, FactUnit, Locale, ProvenanceType
from core.contracts.facts import (
    FACT_KEY_REGISTRY,
    BusinessProfileSnapshot,
    CanonicalFactKey,
    Fact,
)
from core.contracts.protocols import LLMGatewayProtocol

logger = logging.getLogger(__name__)

_ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")

_FRACTION_WORDS: dict[str, float] = {
    "ربع": 0.25,
    "خمس": 0.20,
    "ثلث": 0.3333,
    "تلت": 0.3333,
    "نص": 0.50,
    "نصف": 0.50,
    "عشر": 0.10,
    "quarter": 0.25,
    "half": 0.50,
    "third": 0.3333,
}

_MULTIPLIER_WORDS: dict[str, float] = {
    "k": 1_000.0,
    "ألف": 1_000.0,
    "الف": 1_000.0,
    "الاف": 1_000.0,
    "آلاف": 1_000.0,
    "m": 1_000_000.0,
    "مليون": 1_000_000.0,
}

_CLAUSE_GAP = r"[^\d،,.;!\n؟]"
_NUM_EXPR = r"(\d+(?:,\d{3})*(?:\.\d+)?)\s*(%|k|m|ألف|الف|الاف|آلاف|مليون)?"

_EXTRACTION_PATTERNS: tuple[tuple[CanonicalFactKey, re.Pattern[str]], ...] = (
    (
        CanonicalFactKey.MONTHLY_AD_BUDGET,
        re.compile(
            r"(?:monthly\s+ad\s*budget|ad\s*budget|budget|ad\s*spend|"
            r"ميزاني[ةه](?:\s+ال(?:إ|ا)علانات)?(?:\s+الشهري[ةه])?|"
            r"مصروف\s*(?:ال)?(?:إ|ا)علانات|بصرف\s*اعلانات|باصرف\s*اعلانات|(?:إ|ا)علانات)"
            rf"{_CLAUSE_GAP}{{0,24}}{_NUM_EXPR}",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.AVG_ORDER_VALUE,
        re.compile(
            r"(?:aov|avg\s*order(?:\s*value)?|average\s*order(?:\s*value)?|"
            r"متوسط\s*(?:قيم[ةه]\s*)?(?:الطلب|الأوردر|الاوردر|السلة)|"
            r"سعر\s*(?:الطلب|الأوردر|الاوردر)|(?:الأوردر|الاوردر)\s*(?:بـ|ب\s+))"
            rf"{_CLAUSE_GAP}{{0,20}}{_NUM_EXPR}",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.COGS_PER_ORDER,
        re.compile(
            r"(?:cogs|product\s*cost|cost\s*of\s*goods|"
            r"تكلف[ةه]\s*(?:البضاع[ةه]|المنتج|الطلب)|البضاع[ةه]\s*(?:بتكلفني|بـ|ب\s+))"
            rf"{_CLAUSE_GAP}{{0,20}}{_NUM_EXPR}",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.RETURN_SHIPPING_LOSS,
        re.compile(
            r"(?:return\s*shipping\s*loss|shipping\s*loss|خسار[ةه]\s*(?:شحن\s*)?المرتجع)"
            rf"{_CLAUSE_GAP}{{0,20}}{_NUM_EXPR}",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.SHIPPING_COST_PER_ORDER,
        re.compile(
            r"(?:shipping(?:\s*cost)?|الشحن|شحن)"
            rf"{_CLAUSE_GAP}{{0,20}}{_NUM_EXPR}",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.COD_FEE_PER_ORDER,
        re.compile(
            r"(?:cod\s*fee|رسوم\s*(?:ال)?(?:تحصيل|cod|الدفع\s*عند\s*الاستلام))"
            rf"{_CLAUSE_GAP}{{0,20}}{_NUM_EXPR}",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.COD_RETURN_RATE,
        re.compile(
            r"(?:cod\s*return\s*rate|return\s*rate|returns|"
            r"نسب[ةه]\s*(?:ال)?مرتجع(?:ات)?|(?:ال)?مرتجع(?:ات)?)"
            rf"{_CLAUSE_GAP}{{0,24}}{_NUM_EXPR}",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.MONTHLY_ORDERS,
        re.compile(
            r"(?:monthly\s*orders|orders/month|orders\s*per\s*month|"
            r"طلبات\s*شهري[ةه]|عدد\s*الطلبات|عندي\s*شهري[اًا]\s*)"
            rf"{_CLAUSE_GAP}{{0,20}}{_NUM_EXPR}",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.WEEKLY_FULFILMENT_CAPACITY,
        re.compile(
            r"(?:weekly\s*(?:fulfilment\s*)?capacity|orders/week|orders\s*per\s*week|"
            r"طاق[ةه]\s*(?:التجهيز\s*)?(?:اسبوعي[ةه]|أسبوعي[ةه])|طلب\s*في\s*ال(?:ا|أ)سبوع)"
            rf"{_CLAUSE_GAP}{{0,20}}{_NUM_EXPR}",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.MONTHLY_FULFILMENT_CAPACITY,
        re.compile(
            r"(?:monthly\s*(?:fulfilment\s*)?capacity|fulfilment\s*limit|"
            r"طاق[ةه]\s*(?:التجهيز|الشحن|شهري[ةه]))"
            rf"{_CLAUSE_GAP}{{0,20}}{_NUM_EXPR}",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.AVAILABLE_WORKING_CAPITAL,
        re.compile(
            r"(?:working\s*capital|cash\s*limit|liquid\s*cash|"
            r"(?:ال)?سيول[ةه]|رأس\s*المال|راس\s*المال)"
            rf"{_CLAUSE_GAP}{{0,20}}{_NUM_EXPR}",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.FIXED_MONTHLY_COSTS,
        re.compile(
            r"(?:fixed\s*(?:monthly\s*)?costs?|overhead|"
            r"(?:ال)?(?:مصاريف|تكاليف)\s*(?:ال)?ثابت[ةه])"
            rf"{_CLAUSE_GAP}{{0,20}}{_NUM_EXPR}",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.TARGET_MONTHLY_NET_PROFIT,
        re.compile(
            r"(?:target\s*(?:monthly\s*)?(?:net\s*)?profit|profit\s*goal|"
            r"هدف\s*(?:ال)?ربح|صافي\s*ربح\s*مستهدف|عايز\s*(?:ا|أ)كسب)"
            rf"{_CLAUSE_GAP}{{0,20}}{_NUM_EXPR}",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.GROSS_MARGIN_RATIO,
        re.compile(
            r"(?:gross\s*(?:profit\s*)?margin|هامش\s*(?:ال)?ربح(?:\s*ال(?:إ|ا)جمالي)?)"
            rf"{_CLAUSE_GAP}{{0,20}}{_NUM_EXPR}",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.REPEAT_PURCHASE_RATE,
        re.compile(
            r"(?:repeat\s*(?:purchase|customer)\s*rate|"
            r"(?:معدل|نسب[ةه])\s*(?:إ|ا)عاد[ةه]\s*الشراء)"
            rf"{_CLAUSE_GAP}{{0,20}}{_NUM_EXPR}",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.BLENDED_CAC,
        re.compile(
            r"(?:blended\s*cac|\bcac\b|customer\s*acquisition\s*cost|"
            r"تكلف[ةه]\s*(?:اكتساب\s*)?العميل)"
            rf"{_CLAUSE_GAP}{{0,20}}{_NUM_EXPR}",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.BLENDED_ROAS,
        re.compile(
            r"(?:blended\s*roas|\broas\b|العائد\s*على\s*ال(?:إ|ا)نفاق)"
            rf"{_CLAUSE_GAP}{{0,20}}{_NUM_EXPR}",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.SALES_TEAM_WEEKLY_HOURS,
        re.compile(
            r"(?:sales\s*(?:team\s*)?(?:weekly\s*)?hours|"
            r"ساعات\s*(?:عمل\s*)?(?:فريق\s*)?المبيعات)"
            rf"{_CLAUSE_GAP}{{0,20}}{_NUM_EXPR}",
            re.IGNORECASE,
        ),
    ),
)

# Fraction-based ratio patterns (e.g., "المرتجع ربع الطلبات", "return rate is a quarter")
_FRACTION_RATIO_PATTERNS: tuple[tuple[CanonicalFactKey, re.Pattern[str]], ...] = (
    (
        CanonicalFactKey.COD_RETURN_RATE,
        re.compile(
            r"(?:(?:ال)?مرتجع(?:ات)?|return\s*rate|returns)"
            r"[^\n.,!؟]{0,20}\b(ربع|خمس|ثلث|تلت|نص|نصف|عشر|quarter|half|third)\b",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.REPEAT_PURCHASE_RATE,
        re.compile(
            r"(?:(?:إ|ا)عاد[ةه]\s*الشراء|بيرجعوا\s*يشتروا|repeat\s*(?:purchase|customers?))"
            r"[^\n.,!؟]{0,20}\b(ربع|خمس|ثلث|تلت|نص|نصف|عشر|quarter|half|third)\b",
            re.IGNORECASE,
        ),
    ),
)

# Colloquial Egyptian spend phrasing where number precedes "اعلانات": e.g. "باصرف 20 ألف إعلانات"
_COLLOQUIAL_SPEND_RE = re.compile(
    rf"(?:بصرف|باصرف|بندفع|بصرف\s*شهريا|spending|spend)\s*(?:حوالي\s*)?{_NUM_EXPR}"
    r"\s*(?:جنيه|ج|دولار|ريال|درهم|usd|egp|sar|aed)?\s*(?:على\s*)?(?:(?:ال)?(?:إ|ا)علانات|ads)",
    re.IGNORECASE,
)


class ExtractedFactCandidate(BaseModel):
    """Single fact candidate returned by structured LLM extraction."""

    key: CanonicalFactKey
    value: float
    evidence_quote: str = Field(min_length=1)
    confidence: float = Field(default=0.9, ge=0.0, le=1.0)


class DiagnosticExtractionPayload(BaseModel):
    """Strict Pydantic contract for `gateway.complete_structured(...)` extraction."""

    facts: list[ExtractedFactCandidate] = Field(default_factory=list)


_EXTRACTION_SYSTEM_PROMPT = (
    "You are Rita's structured business fact extractor (English + Egyptian/MSA Arabic).\n"
    "Extract ONLY business metrics explicitly stated by the user into canonical keys.\n"
    "Strict rules:\n"
    "1. NEVER guess, estimate, or compute any number the user did not state.\n"
    "2. Understand Egyptian Arabic colloquialisms: e.g. 'الأوردر بـ 450' -> avg_order_value=450, "
    "'السيولة 50 ألف' -> available_working_capital=50000, 'المرتجع ربع الطلبات' -> "
    "cod_return_rate=0.25, 'باصرف 20k إعلانات' -> monthly_ad_budget=20000.\n"
    "3. Convert all percentage/ratio metrics (cod_return_rate, gross_margin_ratio, "
    "repeat_purchase_rate) to decimals in [0.0, 1.0] (e.g. 22% -> 0.22).\n"
    "4. Every extracted fact MUST include an exact `evidence_quote` copied from the user message."
)


def _normalize_numeric_value(raw_num_str: str, suffix: str | None) -> float:
    val = float(raw_num_str.replace(",", ""))
    if suffix:
        low = suffix.lower()
        mult = _MULTIPLIER_WORDS.get(low)
        if mult is not None:
            val *= mult
    return val


def _validate_and_build_fact(
    *,
    key: CanonicalFactKey,
    value: float,
    profile: BusinessProfileSnapshot,
    source_ref: str,
    confidence: float,
) -> Fact | None:
    """Validate value against `FACT_KEY_REGISTRY` and construct a canonical `Fact`."""
    spec = FACT_KEY_REGISTRY[key]
    normalized_val = float(value)

    if spec.unit == FactUnit.RATIO:
        if 1.0 < normalized_val <= 100.0:
            normalized_val = round(normalized_val / 100.0, 6)
        if not (0.0 <= normalized_val <= 1.0):
            return None

    if spec.min_value is not None and normalized_val < spec.min_value:
        return None
    if spec.max_value is not None and normalized_val > spec.max_value:
        return None

    return Fact(
        business_id=profile.business_id,
        key=key.value,
        value=normalized_val,
        unit=spec.unit,
        currency=profile.currency if spec.unit == FactUnit.CURRENCY else None,
        provenance_type=ProvenanceType.USER_DATA,
        source_ref=source_ref,
        confidence=confidence,
    )


def _quote_is_grounded(evidence_quote: str, normalized_message: str) -> bool:
    """Verify the LLM's evidence_quote actually reflects text in the user's message."""
    norm_quote = " ".join(evidence_quote.translate(_ARABIC_DIGITS).lower().split())
    norm_msg = " ".join(normalized_message.lower().split())
    if not norm_quote:
        return False
    if norm_quote in norm_msg:
        return True
    # Allow minor punctuation/wording variation as long as all digits or fraction words match
    quote_nums = re.findall(r"\d+(?:\.\d+)?", norm_quote.replace(",", ""))
    if quote_nums:
        msg_no_commas = norm_msg.replace(",", "")
        return all(num in msg_no_commas for num in quote_nums)
    return any(word in norm_quote and word in norm_msg for word in _FRACTION_WORDS)


class BilingualDiagnosticExtractor:
    """Hybrid bilingual diagnostic extractor implementing `DiagnosticExtractorProtocol`."""

    def __init__(self, gateway: LLMGatewayProtocol | None = None) -> None:
        self.gateway = gateway

    def _extract_via_regex(
        self,
        *,
        normalized_message: str,
        profile: BusinessProfileSnapshot,
        locale: Locale,
    ) -> dict[CanonicalFactKey, Fact]:
        found: dict[CanonicalFactKey, Fact] = {}
        source_ref = f"Diagnostic extractor ({locale.value})"

        for key, pattern in _EXTRACTION_PATTERNS:
            match = pattern.search(normalized_message)
            if not match:
                continue
            raw_val = _normalize_numeric_value(match.group(1), match.group(2))
            fact = _validate_and_build_fact(
                key=key,
                value=raw_val,
                profile=profile,
                source_ref=source_ref,
                confidence=0.9,
            )
            if fact is not None:
                found[key] = fact

        # Colloquial spend phrasing ("باصرف 20 ألف إعلانات")
        if CanonicalFactKey.MONTHLY_AD_BUDGET not in found:
            spend_match = _COLLOQUIAL_SPEND_RE.search(normalized_message)
            if spend_match and spend_match.group(1):
                raw_val = _normalize_numeric_value(spend_match.group(1), spend_match.group(2))
                fact = _validate_and_build_fact(
                    key=CanonicalFactKey.MONTHLY_AD_BUDGET,
                    value=raw_val,
                    profile=profile,
                    source_ref=source_ref,
                    confidence=0.88,
                )
                if fact is not None:
                    found[CanonicalFactKey.MONTHLY_AD_BUDGET] = fact

        # Fraction-word ratio extraction ("المرتجع ربع الطلبات")
        for key, frac_pattern in _FRACTION_RATIO_PATTERNS:
            if key in found:
                continue
            frac_match = frac_pattern.search(normalized_message)
            if not frac_match:
                continue
            word = frac_match.group(1).lower()
            ratio = _FRACTION_WORDS.get(word)
            if ratio is not None:
                fact = _validate_and_build_fact(
                    key=key,
                    value=ratio,
                    profile=profile,
                    source_ref=source_ref,
                    confidence=0.85,
                )
                if fact is not None:
                    found[key] = fact

        return found

    async def extract_facts(
        self,
        *,
        user_message: str,
        profile: BusinessProfileSnapshot,
        locale: Locale,
    ) -> list[Fact]:
        """Extract canonical `Fact` items from EN/AR messages (LLM structured + regex fallback)."""
        normalized = user_message.translate(_ARABIC_DIGITS)
        extracted_map: dict[CanonicalFactKey, Fact] = {}

        if self.gateway is not None:
            try:
                payload = await self.gateway.complete_structured(
                    system_prompt=_EXTRACTION_SYSTEM_PROMPT,
                    user_prompt=user_message,
                    response_model=DiagnosticExtractionPayload,
                    locale=locale,
                )
                source_ref = f"Diagnostic LLM extractor ({locale.value})"
                for cand in payload.facts:
                    if not _quote_is_grounded(cand.evidence_quote, normalized):
                        logger.warning(
                            "Rejected ungrounded extracted fact %s=%s (quote=%r)",
                            cand.key.value,
                            cand.value,
                            cand.evidence_quote,
                        )
                        continue
                    fact = _validate_and_build_fact(
                        key=cand.key,
                        value=cand.value,
                        profile=profile,
                        source_ref=source_ref,
                        confidence=cand.confidence,
                    )
                    if fact is not None:
                        extracted_map[cand.key] = fact
            except Exception as exc:
                logger.warning(
                    "Structured LLM diagnostic extraction unavailable (%s); falling back to regex.",
                    type(exc).__name__,
                )

        # Merge deterministic regex extraction for any canonical keys not already extracted
        regex_map = self._extract_via_regex(
            normalized_message=normalized,
            profile=profile,
            locale=locale,
        )
        for key, fact in regex_map.items():
            extracted_map.setdefault(key, fact)

        return list(extracted_map.values())

    def classify_business(
        self,
        profile: BusinessProfileSnapshot,
    ) -> tuple[BusinessStage, Bottleneck]:
        """Classify growth stage and primary bottleneck strictly from verified profile facts."""
        orders = profile.get_numeric(CanonicalFactKey.MONTHLY_ORDERS)
        if orders is None:
            stage = profile.stage
        elif orders <= 0:
            stage = BusinessStage.IDEA
        elif orders < 50:
            stage = BusinessStage.FIRST_CUSTOMERS
        elif orders < 500:
            stage = BusinessStage.GROWTH
        else:
            stage = BusinessStage.SCALE

        return_rate = profile.get_numeric(CanonicalFactKey.COD_RETURN_RATE)
        ad_budget = profile.get_numeric(CanonicalFactKey.MONTHLY_AD_BUDGET)
        aov = profile.get_numeric(CanonicalFactKey.AVG_ORDER_VALUE)
        cogs = profile.get_numeric(CanonicalFactKey.COGS_PER_ORDER)
        shipping = profile.get_numeric(CanonicalFactKey.SHIPPING_COST_PER_ORDER, 0.0) or 0.0
        cod_fee = profile.get_numeric(CanonicalFactKey.COD_FEE_PER_ORDER, 0.0) or 0.0
        working_capital = profile.get_numeric(CanonicalFactKey.AVAILABLE_WORKING_CAPITAL)
        monthly_cap = profile.get_numeric(CanonicalFactKey.MONTHLY_FULFILMENT_CAPACITY)
        weekly_cap = profile.get_numeric(CanonicalFactKey.WEEKLY_FULFILMENT_CAPACITY)
        effective_cap = (
            monthly_cap
            if monthly_cap is not None
            else (weekly_cap * 4.33 if weekly_cap is not None else None)
        )
        blended_roas = profile.get_numeric(CanonicalFactKey.BLENDED_ROAS)
        blended_cac = profile.get_numeric(CanonicalFactKey.BLENDED_CAC)
        gross_margin = profile.get_numeric(CanonicalFactKey.GROSS_MARGIN_RATIO)

        # 1. High COD return rate (>= 18%)
        if return_rate is not None and return_rate >= 0.18:
            return stage, Bottleneck.HIGH_RETURN_RATE

        # 2. Fulfilment capacity ceiling (>= 85% utilization or explicit tight cap)
        if effective_cap is not None and effective_cap > 0 and (
            (orders is not None and orders >= 0.85 * effective_cap)
            or (orders is None and ad_budget is not None and effective_cap <= 400)
        ):
            return stage, Bottleneck.CAPACITY_LIMIT

        # 3. Cashflow / working capital crunch (only when liquid cash is actually tight)
        if working_capital is not None:
            monthly_cash_need = (ad_budget or 0.0) + (
                (orders or 0.0) * (cogs or 0.0)
            )
            if working_capital <= 0 or (
                monthly_cash_need > 0 and working_capital < monthly_cash_need
            ):
                return stage, Bottleneck.CASHFLOW_CRUNCH

        # 4. High CAC / weak ROAS
        unit_margin = (
            (aov - cogs - shipping - cod_fee) if (aov is not None and cogs is not None) else None
        )
        if (blended_roas is not None and blended_roas < 2.0) or (
            blended_cac is not None
            and unit_margin is not None
            and unit_margin > 0
            and blended_cac >= 0.70 * unit_margin
        ):
            return stage, Bottleneck.HIGH_CAC

        # 5. Low net/gross margin
        if (gross_margin is not None and gross_margin < 0.30) or (
            unit_margin is not None and aov is not None and aov > 0 and (unit_margin / aov) < 0.20
        ):
            return stage, Bottleneck.LOW_NET_MARGIN

        # 6. Fallback: if financial facts exist without a specific crisis, focus on margin;
        #    if profile has almost no facts yet, honestly report UNKNOWN.
        if not profile.facts:
            return stage, Bottleneck.UNKNOWN
        return stage, Bottleneck.LOW_NET_MARGIN
