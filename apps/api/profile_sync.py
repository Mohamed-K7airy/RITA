"""Supabase/Postgres Living Business Profile bridge helpers (`apps/api/profile_sync.py`).

Connects `Rita-Backend` (Node.js) directly to محمد خيري's `PostgresProfileRepository`
so businesses and facts created/updated from the web app persist in Supabase.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any
from uuid import uuid4

from core.contracts.common import (
    Bottleneck,
    BusinessStage,
    Currency,
    FactUnit,
    Locale,
    ProvenanceType,
)
from core.contracts.facts import BusinessProfileSnapshot, Fact

_CURRENCY_MAP = {c.value: c for c in Currency}
_LOCALE_MAP = {loc.value: loc for loc in Locale}
_STAGE_MAP = {s.value: s for s in BusinessStage}
_BOTTLENECK_MAP = {b.value: b for b in Bottleneck}
_UNIT_MAP = {u.value: u for u in FactUnit}
_PROVENANCE_MAP = {p.value: p for p in ProvenanceType}

# Backend unit names sometimes differ slightly from core/contracts FactUnit
_UNIT_ALIASES = {
    "currency": FactUnit.CURRENCY,
    "money": FactUnit.CURRENCY,
    "ratio": FactUnit.RATIO,
    "percent": FactUnit.RATIO,
    "percentage": FactUnit.RATIO,
    "count": FactUnit.COUNT,
    "number": FactUnit.COUNT,
    "days": FactUnit.DAYS,
    "hours": FactUnit.HOURS,
    "text": FactUnit.TEXT,
    "string": FactUnit.TEXT,
    "bool": FactUnit.TEXT,
    "boolean": FactUnit.TEXT,
}

_PROVENANCE_ALIASES = {
    "user_data": ProvenanceType.USER_DATA,
    "user_input": ProvenanceType.USER_DATA,
    "sourced": ProvenanceType.SOURCED,
    "computed": ProvenanceType.COMPUTED,
    "optimized": ProvenanceType.OPTIMIZED,
    "estimated": ProvenanceType.ESTIMATED,
}


def _safe_currency(raw: Any, fallback: Currency = Currency.EGP) -> Currency:
    key = str(raw or "").strip().upper()
    return _CURRENCY_MAP.get(key, fallback)


def _safe_locale(raw: Any) -> Locale:
    key = str(raw or "").strip().lower()
    return _LOCALE_MAP.get(key, Locale.EN)


def _safe_stage(raw: Any) -> BusinessStage:
    key = str(raw or "").strip().lower()
    return _STAGE_MAP.get(key, BusinessStage.GROWTH)


def _safe_bottleneck(raw: Any) -> Bottleneck:
    key = str(raw or "").strip().lower()
    return _BOTTLENECK_MAP.get(key, Bottleneck.UNKNOWN)


def _safe_date(raw: Any) -> date:
    if isinstance(raw, date) and not isinstance(raw, datetime):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            return date.fromisoformat(raw.strip()[:10])
        except ValueError:
            pass
    return date.today()


def build_business_snapshot_from_payload(payload: dict[str, Any]) -> BusinessProfileSnapshot:
    """Convert a `Rita-Backend` business payload into a validated `BusinessProfileSnapshot`."""
    biz_id = str(payload.get("businessId") or payload.get("_id") or payload.get("id") or "").strip()
    if not biz_id:
        raise ValueError("businessId is required")
    return BusinessProfileSnapshot(
        business_id=biz_id,
        name=str(payload.get("name") or "")[:255],
        niche=str(payload.get("niche") or "ecommerce")[:64],
        locale=_safe_locale(payload.get("locale")),
        currency=_safe_currency(payload.get("currency") or payload.get("baseCurrency")),
        stage=_safe_stage(payload.get("stage")),
        bottleneck=_safe_bottleneck(payload.get("bottleneck")),
    )


def build_facts_from_payload(
    business_id: str,
    raw_facts: list[dict[str, Any]],
) -> tuple[list[Fact], list[dict[str, str]]]:
    """Convert `Rita-Backend` fact objects into `core.contracts.facts.Fact` instances.

    Returns `(valid_facts, skipped_errors)` so a single incompatible custom key never drops
    the rest of a batch.
    """
    valid: list[Fact] = []
    skipped: list[dict[str, str]] = []

    for item in raw_facts:
        key = str(item.get("key") or "").strip().lower()
        if not key:
            skipped.append({"key": "", "reason": "missing key"})
            continue

        unit_raw = str(item.get("unit") or "text").strip().lower()
        unit = _UNIT_MAP.get(unit_raw) or _UNIT_ALIASES.get(unit_raw) or FactUnit.TEXT

        prov_raw = str(item.get("provenanceType") or item.get("provenance_type") or "user_data")
        prov = (
            _PROVENANCE_MAP.get(prov_raw.strip().lower())
            or _PROVENANCE_ALIASES.get(prov_raw.strip().lower())
            or ProvenanceType.USER_DATA
        )

        val_num = item.get("valueNumber")
        if val_num is None:
            val_num = item.get("value_num")
        val_text = item.get("valueText")
        if val_text is None:
            val_text = item.get("value_text")
        val_bool = item.get("valueBool")

        value: float | str
        if val_num is not None and str(val_num).strip() != "":
            try:
                num = float(val_num)
                if unit == FactUnit.RATIO and num > 1.0 and num <= 100.0:
                    num = num / 100.0
                value = num
            except (TypeError, ValueError):
                skipped.append({"key": key, "reason": f"invalid numeric value: {val_num!r}"})
                continue
        elif val_text is not None:
            unit = FactUnit.TEXT
            value = str(val_text)
        elif val_bool is not None:
            unit = FactUnit.TEXT
            value = "true" if bool(val_bool) else "false"
        else:
            skipped.append({"key": key, "reason": "empty value"})
            continue

        currency = _safe_currency(item.get("currency")) if unit == FactUnit.CURRENCY else None
        source_ref = str(
            item.get("sourceRef") or item.get("source_ref") or "rita-backend"
        ).strip()
        if not source_ref:
            source_ref = "rita-backend"

        try:
            confidence = float(item.get("confidence", 1.0))
        except (TypeError, ValueError):
            confidence = 1.0
        confidence = max(0.0, min(1.0, confidence))

        fact_id = str(item.get("_id") or item.get("id") or item.get("fact_id") or "").strip()
        if not fact_id:
            fact_id = f"fact_{uuid4().hex[:12]}"

        try:
            version = max(1, int(item.get("version", 1)))
        except (TypeError, ValueError):
            version = 1

        try:
            fact = Fact(
                fact_id=fact_id[:64],
                business_id=business_id,
                key=key[:128],
                value=value,
                unit=unit,
                currency=currency,
                provenance_type=prov,
                source_ref=source_ref,
                confidence=confidence,
                as_of=_safe_date(item.get("asOf") or item.get("as_of")),
                version=version,
            )
            valid.append(fact)
        except Exception as exc:
            skipped.append({"key": key, "reason": str(exc)[:160]})

    return valid, skipped
