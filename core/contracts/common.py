"""Common enums and bilingual primitives shared across all Rita modules.

Rule: `core/contracts` must NEVER depend on FastAPI, SQLAlchemy, LangGraph,
OR solvers, or LLM SDKs. Pure Python stdlib + Pydantic v2 only.
"""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field


class Locale(StrEnum):
    """First-class supported product languages."""

    EN = "en"
    AR = "ar"


class Currency(StrEnum):
    """Supported MVP business currencies."""

    USD = "USD"
    EGP = "EGP"
    SAR = "SAR"
    AED = "AED"


class ProvenanceType(StrEnum):
    """Mandatory provenance tag for every stored or displayed business number."""

    USER_DATA = "user_data"
    SOURCED = "sourced"
    COMPUTED = "computed"
    OPTIMIZED = "optimized"
    ESTIMATED = "estimated"


class FactUnit(StrEnum):
    """Canonical unit types for business facts."""

    CURRENCY = "currency"
    RATIO = "ratio"  # Always stored in [0.0, 1.0], NEVER as 0..100.
    COUNT = "count"
    DAYS = "days"
    HOURS = "hours"
    TEXT = "text"


class BusinessStage(StrEnum):
    """Growth lifecycle stage classified during diagnostic."""

    IDEA = "idea"
    FIRST_CUSTOMERS = "first_customers"
    GROWTH = "growth"
    SCALE = "scale"


class Bottleneck(StrEnum):
    """Primary operational/financial bottleneck."""

    HIGH_RETURN_RATE = "high_return_rate"
    LOW_NET_MARGIN = "low_net_margin"
    HIGH_CAC = "high_cac"
    CASHFLOW_CRUNCH = "cashflow_crunch"
    CAPACITY_LIMIT = "capacity_limit"
    LOW_CONVERSION = "low_conversion"
    UNKNOWN = "unknown"


class BilingualText(BaseModel):
    """Bilingual display string supporting EN (LTR) and AR (RTL)."""

    en: str = Field(min_length=1)
    ar: str = Field(min_length=1)

    def for_locale(self, locale: Locale) -> str:
        """Return localized text for the requested locale."""
        return self.ar if locale == Locale.AR else self.en
