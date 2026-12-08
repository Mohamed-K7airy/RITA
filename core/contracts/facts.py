"""Living Business Profile & Fact contracts (Canonical English Keys + Provenance)."""

from __future__ import annotations

import re
from datetime import date
from enum import StrEnum
from uuid import uuid4

from pydantic import BaseModel, Field, field_validator, model_validator

from core.contracts.common import (
    BilingualText,
    Bottleneck,
    BusinessStage,
    Currency,
    FactUnit,
    Locale,
    ProvenanceType,
)

_SNAKE_CASE_RE = re.compile(r"^[a-z][a-z0-9_]*$")


class CanonicalFactKey(StrEnum):
    """Canonical English fact keys shared across all Rita modules.

    Do NOT invent ad-hoc keys inside prompts, CSV parsers, or solvers.
    Propose additions here via PR reviewed by the AI/OR Lead and Backend Lead.
    """

    MONTHLY_AD_BUDGET = "monthly_ad_budget"
    AVG_ORDER_VALUE = "avg_order_value"
    COGS_PER_ORDER = "cogs_per_order"
    SHIPPING_COST_PER_ORDER = "shipping_cost_per_order"
    COD_FEE_PER_ORDER = "cod_fee_per_order"
    COD_RETURN_RATE = "cod_return_rate"
    RETURN_SHIPPING_LOSS = "return_shipping_loss"
    MONTHLY_ORDERS = "monthly_orders"
    WEEKLY_FULFILMENT_CAPACITY = "weekly_fulfilment_capacity"
    MONTHLY_FULFILMENT_CAPACITY = "monthly_fulfilment_capacity"
    AVAILABLE_WORKING_CAPITAL = "available_working_capital"
    FIXED_MONTHLY_COSTS = "fixed_monthly_costs"
    TARGET_MONTHLY_NET_PROFIT = "target_monthly_net_profit"
    GROSS_MARGIN_RATIO = "gross_margin_ratio"
    REPEAT_PURCHASE_RATE = "repeat_purchase_rate"
    BLENDED_CAC = "blended_cac"
    BLENDED_ROAS = "blended_roas"
    SALES_TEAM_WEEKLY_HOURS = "sales_team_weekly_hours"


class FactKeySpec(BaseModel):
    """Metadata describing a canonical fact key."""

    key: CanonicalFactKey
    unit: FactUnit
    label: BilingualText
    min_value: float | None = None
    max_value: float | None = None


FACT_KEY_REGISTRY: dict[CanonicalFactKey, FactKeySpec] = {
    CanonicalFactKey.MONTHLY_AD_BUDGET: FactKeySpec(
        key=CanonicalFactKey.MONTHLY_AD_BUDGET,
        unit=FactUnit.CURRENCY,
        label=BilingualText(en="Monthly Ad Budget", ar="ميزانية الإعلانات الشهرية"),
        min_value=0.0,
    ),
    CanonicalFactKey.AVG_ORDER_VALUE: FactKeySpec(
        key=CanonicalFactKey.AVG_ORDER_VALUE,
        unit=FactUnit.CURRENCY,
        label=BilingualText(en="Average Order Value (AOV)", ar="متوسط قيمة الطلب"),
        min_value=0.0,
    ),
    CanonicalFactKey.COGS_PER_ORDER: FactKeySpec(
        key=CanonicalFactKey.COGS_PER_ORDER,
        unit=FactUnit.CURRENCY,
        label=BilingualText(en="Cost of Goods Sold per Order", ar="تكلفة البضاعة للطلب"),
        min_value=0.0,
    ),
    CanonicalFactKey.SHIPPING_COST_PER_ORDER: FactKeySpec(
        key=CanonicalFactKey.SHIPPING_COST_PER_ORDER,
        unit=FactUnit.CURRENCY,
        label=BilingualText(en="Shipping Cost per Order", ar="تكلفة الشحن للطلب"),
        min_value=0.0,
    ),
    CanonicalFactKey.COD_FEE_PER_ORDER: FactKeySpec(
        key=CanonicalFactKey.COD_FEE_PER_ORDER,
        unit=FactUnit.CURRENCY,
        label=BilingualText(en="COD Fee per Order", ar="رسوم الدفع عند الاستلام للطلب"),
        min_value=0.0,
    ),
    CanonicalFactKey.COD_RETURN_RATE: FactKeySpec(
        key=CanonicalFactKey.COD_RETURN_RATE,
        unit=FactUnit.RATIO,
        label=BilingualText(en="COD Return Rate", ar="نسبة مرتجعات الدفع عند الاستلام"),
        min_value=0.0,
        max_value=1.0,
    ),
    CanonicalFactKey.RETURN_SHIPPING_LOSS: FactKeySpec(
        key=CanonicalFactKey.RETURN_SHIPPING_LOSS,
        unit=FactUnit.CURRENCY,
        label=BilingualText(en="Shipping Loss per Returned Order", ar="خسارة الشحن للطلب المرتجع"),
        min_value=0.0,
    ),
    CanonicalFactKey.MONTHLY_ORDERS: FactKeySpec(
        key=CanonicalFactKey.MONTHLY_ORDERS,
        unit=FactUnit.COUNT,
        label=BilingualText(en="Monthly Orders", ar="عدد الطلبات الشهري"),
        min_value=0.0,
    ),
    CanonicalFactKey.WEEKLY_FULFILMENT_CAPACITY: FactKeySpec(
        key=CanonicalFactKey.WEEKLY_FULFILMENT_CAPACITY,
        unit=FactUnit.COUNT,
        label=BilingualText(en="Weekly Fulfilment Capacity", ar="طاقة التجهيز والشحن الأسبوعية"),
        min_value=0.0,
    ),
    CanonicalFactKey.MONTHLY_FULFILMENT_CAPACITY: FactKeySpec(
        key=CanonicalFactKey.MONTHLY_FULFILMENT_CAPACITY,
        unit=FactUnit.COUNT,
        label=BilingualText(en="Monthly Fulfilment Capacity", ar="طاقة التجهيز والشحن الشهرية"),
        min_value=0.0,
    ),
    CanonicalFactKey.AVAILABLE_WORKING_CAPITAL: FactKeySpec(
        key=CanonicalFactKey.AVAILABLE_WORKING_CAPITAL,
        unit=FactUnit.CURRENCY,
        label=BilingualText(
            en="Available Working Capital",
            ar="رأس المال العامل / السيولة المتاحة",
        ),
        min_value=0.0,
    ),
    CanonicalFactKey.FIXED_MONTHLY_COSTS: FactKeySpec(
        key=CanonicalFactKey.FIXED_MONTHLY_COSTS,
        unit=FactUnit.CURRENCY,
        label=BilingualText(en="Fixed Monthly Costs", ar="التكاليف الشهرية الثابتة"),
        min_value=0.0,
    ),
    CanonicalFactKey.TARGET_MONTHLY_NET_PROFIT: FactKeySpec(
        key=CanonicalFactKey.TARGET_MONTHLY_NET_PROFIT,
        unit=FactUnit.CURRENCY,
        label=BilingualText(en="Target Monthly Net Profit", ar="صافي الربح الشهري المستهدف"),
    ),
    CanonicalFactKey.GROSS_MARGIN_RATIO: FactKeySpec(
        key=CanonicalFactKey.GROSS_MARGIN_RATIO,
        unit=FactUnit.RATIO,
        label=BilingualText(en="Gross Margin Ratio", ar="نسبة هامش الربح الإجمالي"),
        min_value=0.0,
        max_value=1.0,
    ),
    CanonicalFactKey.REPEAT_PURCHASE_RATE: FactKeySpec(
        key=CanonicalFactKey.REPEAT_PURCHASE_RATE,
        unit=FactUnit.RATIO,
        label=BilingualText(en="Repeat Purchase Rate", ar="معدل إعادة الشراء"),
        min_value=0.0,
        max_value=1.0,
    ),
    CanonicalFactKey.BLENDED_CAC: FactKeySpec(
        key=CanonicalFactKey.BLENDED_CAC,
        unit=FactUnit.CURRENCY,
        label=BilingualText(en="Blended CAC", ar="متوسط تكلفة اكتساب العميل"),
        min_value=0.0,
    ),
    CanonicalFactKey.BLENDED_ROAS: FactKeySpec(
        key=CanonicalFactKey.BLENDED_ROAS,
        unit=FactUnit.COUNT,
        label=BilingualText(en="Blended ROAS", ar="متوسط العائد على الإنفاق الإعلاني"),
        min_value=0.0,
    ),
    CanonicalFactKey.SALES_TEAM_WEEKLY_HOURS: FactKeySpec(
        key=CanonicalFactKey.SALES_TEAM_WEEKLY_HOURS,
        unit=FactUnit.HOURS,
        label=BilingualText(en="Sales Team Weekly Hours", ar="ساعات فريق المبيعات الأسبوعية"),
        min_value=0.0,
    ),
}


def _new_fact_id() -> str:
    return f"fct_{uuid4().hex[:8]}"


class Fact(BaseModel):
    """Single versioned business fact with mandatory provenance."""

    fact_id: str = Field(default_factory=_new_fact_id)
    business_id: str = Field(min_length=1)
    key: str = Field(min_length=1)
    value: float | int | str
    unit: FactUnit
    currency: Currency | None = None
    provenance_type: ProvenanceType
    source_ref: str = Field(min_length=1)
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)
    as_of: date = Field(default_factory=date.today)
    version: int = Field(default=1, ge=1)

    @field_validator("key")
    @classmethod
    def _validate_canonical_snake_case(cls, v: str) -> str:
        if not _SNAKE_CASE_RE.match(v):
            raise ValueError(
                f"Fact key '{v}' must be canonical lowercase snake_case (e.g. 'cod_return_rate')."
            )
        return v

    @model_validator(mode="after")
    def _validate_unit_constraints(self) -> Fact:
        if self.unit == FactUnit.RATIO:
            if not isinstance(self.value, (int, float)):
                raise ValueError("Ratio fact value must be numeric.")
            if not (0.0 <= float(self.value) <= 1.0):
                raise ValueError(
                    f"Ratio fact '{self.key}' must be in [0.0, 1.0], got {self.value}. "
                    "Convert percentages (e.g. 22%) to 0.22 before storing."
                )
        if self.unit == FactUnit.CURRENCY and not isinstance(self.value, (int, float)):
            raise ValueError(f"Currency fact '{self.key}' must be numeric.")
        return self


class BusinessProfileSnapshot(BaseModel):
    """Structured snapshot of the Living Business Profile passed to core modules."""

    business_id: str = Field(min_length=1)
    name: str = ""
    niche: str = "ecommerce"
    locale: Locale = Locale.EN
    currency: Currency = Currency.USD
    stage: BusinessStage = BusinessStage.GROWTH
    bottleneck: Bottleneck = Bottleneck.UNKNOWN
    facts: dict[str, Fact] = Field(default_factory=dict)

    def get_numeric(
        self, key: str | CanonicalFactKey, default: float | None = None
    ) -> float | None:
        """Read a numeric fact value by canonical key."""
        k = str(key)
        fact = self.facts.get(k)
        if fact is None or not isinstance(fact.value, (int, float)):
            return default
        return float(fact.value)

    def upsert_facts(self, incoming: list[Fact]) -> BusinessProfileSnapshot:
        """Return a new snapshot with incoming facts version-incremented cleanly."""
        updated = dict(self.facts)
        for fact in incoming:
            prev = updated.get(fact.key)
            next_version = (prev.version + 1) if prev is not None else fact.version
            updated[fact.key] = fact.model_copy(
                update={
                    "business_id": self.business_id,
                    "version": next_version,
                    "currency": (
                        fact.currency
                        if fact.currency is not None
                        else (self.currency if fact.unit == FactUnit.CURRENCY else None)
                    ),
                }
            )
        return self.model_copy(update={"facts": updated})

    def verified_number_pool(self) -> dict[str, float]:
        """Return all verified numeric fact values keyed by provenance label for core/trust."""
        pool: dict[str, float] = {}
        for key, fact in self.facts.items():
            if isinstance(fact.value, (int, float)):
                val = float(fact.value)
                pool[f"profile:{key}"] = val
                if fact.unit == FactUnit.RATIO:
                    # Also register percentage representation (e.g., 0.22 -> 22.0%)
                    pool[f"profile:{key}_pct"] = round(val * 100.0, 6)
        return pool
