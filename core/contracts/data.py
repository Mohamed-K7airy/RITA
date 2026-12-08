"""Client Sales Data Analysis & Niche Benchmarks contracts (`core/contracts/data.py`).

Owner of implementation (`core/data`): جشوا.
"""

from __future__ import annotations

from datetime import date

from pydantic import BaseModel, Field

from core.contracts.common import Currency, FactUnit
from core.contracts.facts import Fact


class SKUContributionMargin(BaseModel):
    """Per-SKU contribution margin aggregate computed locally (zero customer PII)."""

    sku: str = Field(min_length=1)
    units_sold: int = Field(ge=0)
    gross_revenue: float = Field(ge=0.0)
    cogs_total: float = Field(ge=0.0)
    return_rate: float = Field(ge=0.0, le=1.0)
    contribution_margin_per_unit: float
    total_contribution_margin: float


class NicheBenchmark(BaseModel):
    """Reference percentile benchmark for a given business niche and market."""

    niche: str = Field(min_length=1)
    market: str = Field(default="EG", min_length=2)
    metric_key: str = Field(min_length=1)
    unit: FactUnit
    p25: float
    median: float
    p75: float
    source_ref: str = Field(min_length=1)
    as_of: date = Field(default_factory=date.today)


class DataAnalysisResult(BaseModel):
    """Aggregate-only output of `core/data` CSV/Excel Polars ingestion."""

    business_id: str = Field(min_length=1)
    filename: str = Field(min_length=1)
    currency: Currency
    rows_processed: int = Field(ge=0)
    pii_columns_dropped: list[str] = Field(default_factory=list)
    facts: list[Fact] = Field(default_factory=list)
    sku_margins: list[SKUContributionMargin] = Field(default_factory=list)
    matched_benchmarks: list[NicheBenchmark] = Field(default_factory=list)
