"""Bilingual Diagnostic & Fact Extraction (`core/diagnostic/extractor.py` — Owner: محمد خيري).

Implements `DiagnosticExtractorProtocol` from `core/contracts/protocols.py`.
Zero dependency on `core/orchestrator` (strict one-way architecture DAG).
"""

from __future__ import annotations

import re

from core.contracts.common import Bottleneck, BusinessStage, FactUnit, Locale, ProvenanceType
from core.contracts.facts import BusinessProfileSnapshot, CanonicalFactKey, Fact
from core.contracts.protocols import LLMGatewayProtocol

_ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")

_EXTRACTION_PATTERNS: tuple[tuple[CanonicalFactKey, FactUnit, re.Pattern[str]], ...] = (
    (
        CanonicalFactKey.MONTHLY_AD_BUDGET,
        FactUnit.CURRENCY,
        re.compile(
            r"(?:budget|ad\s*spend|ميزاني[ةه]|مصروف\s*اعلانات|إعلانات)[^\d]{0,20}(\d+(?:,\d{3})*(?:\.\d+)?)",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.AVG_ORDER_VALUE,
        FactUnit.CURRENCY,
        re.compile(
            r"(?:aov|avg\s*order|average\s*order|متوسط\s*(?:الطلب|الأوردر|السلة)|سعر\s*الطلب)[^\d]{0,20}(\d+(?:,\d{3})*(?:\.\d+)?)",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.COGS_PER_ORDER,
        FactUnit.CURRENCY,
        re.compile(
            r"(?:cogs|product\s*cost|تكلف[ةه]\s*(?:البضاع[ةه]|المنتج|الطلب))[^\d]{0,20}(\d+(?:,\d{3})*(?:\.\d+)?)",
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
            r"(?:weekly\s*capacity|orders/week|طاق[ةه]\s*(?:اسبوعي[ةه]|أسبوعي[ةه])|طلب\s*في\s*الاسبوع)[^\d]{0,20}(\d+(?:,\d{3})*)",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.MONTHLY_FULFILMENT_CAPACITY,
        FactUnit.COUNT,
        re.compile(
            r"(?:monthly\s*capacity|fulfilment\s*limit|طاق[ةه]\s*(?:التجهيز|الشحن|شهري[ةه]))[^\d]{0,20}(\d+(?:,\d{3})*)",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.AVAILABLE_WORKING_CAPITAL,
        FactUnit.CURRENCY,
        re.compile(
            r"(?:working\s*capital|cash\s*limit|سيول[ةه]|رأس\s*المال)[^\d]{0,20}(\d+(?:,\d{3})*(?:\.\d+)?)",
            re.IGNORECASE,
        ),
    ),
    (
        CanonicalFactKey.TARGET_MONTHLY_NET_PROFIT,
        FactUnit.CURRENCY,
        re.compile(
            r"(?:target\s*(?:net\s*)?profit|profit\s*goal|هدف\s*(?:الربح|ربح)|عايز\s*اكسب|عايز\s*أكسب)[^\d]{0,20}(\d+(?:,\d{3})*(?:\.\d+)?)",
            re.IGNORECASE,
        ),
    ),
)


class BilingualDiagnosticExtractor:
    """Production diagnostic extractor implementing `DiagnosticExtractorProtocol`.

    TODO (محمد خيري / المهندس الخامس إن وُجد):
        1. Upgrade `extract_facts` to call `gateway.complete_structured(...)` with a
           Pydantic extraction schema mapped strictly to `CanonicalFactKey`.
        2. Handle Egyptian Arabic colloquialisms ("الأوردر بـ 450", "المرتجع ربع الطلبات",
           "السيولة 50 ألف").
        3. Normalize all percentage mentions to `[0.0, 1.0]` ratios before instantiating `Fact`.
        4. Build the adaptive bilingual question bank prioritizing highest-leverage missing facts.
    """

    def __init__(self, gateway: LLMGatewayProtocol | None = None) -> None:
        self.gateway = gateway

    async def extract_facts(
        self,
        *,
        user_message: str,
        profile: BusinessProfileSnapshot,
        locale: Locale,
    ) -> list[Fact]:
        normalized = user_message.translate(_ARABIC_DIGITS)
        extracted: list[Fact] = []
        for key, unit, pattern in _EXTRACTION_PATTERNS:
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
                    source_ref=f"Diagnostic extractor ({locale.value})",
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
