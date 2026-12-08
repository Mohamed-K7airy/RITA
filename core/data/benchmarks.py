"""Niche Benchmarks Registry (`core/data/benchmarks.py` — Owner: جشوا)."""

from __future__ import annotations

from datetime import date

from core.contracts.common import FactUnit
from core.contracts.data import NicheBenchmark

# Starter reference benchmarks (replace/expand with sourced market studies)
STARTER_BENCHMARKS: tuple[NicheBenchmark, ...] = (
    NicheBenchmark(
        niche="ecommerce",
        market="EG",
        metric_key="cod_return_rate",
        unit=FactUnit.RATIO,
        p25=0.12,
        median=0.20,
        p75=0.30,
        source_ref="MENA COD Logistics Baseline (Starter Benchmark — replace with sourced study)",
        as_of=date(2026, 11, 1),
    ),
    NicheBenchmark(
        niche="ecommerce",
        market="EG",
        metric_key="gross_margin_ratio",
        unit=FactUnit.RATIO,
        p25=0.35,
        median=0.48,
        p75=0.62,
        source_ref="MENA D2C Retail Baseline (Starter Benchmark — replace with sourced study)",
        as_of=date(2026, 11, 1),
    ),
    NicheBenchmark(
        niche="pharmacy",
        market="EG",
        metric_key="gross_margin_ratio",
        unit=FactUnit.RATIO,
        p25=0.18,
        median=0.24,
        p75=0.31,
        source_ref="Retail Pharmacy Baseline (Starter Benchmark — replace with sourced study)",
        as_of=date(2026, 11, 1),
    ),
)


def get_benchmarks_for_niche(niche: str, market: str = "EG") -> list[NicheBenchmark]:
    """Return reference percentile benchmarks matching a niche and market."""
    n = niche.lower().strip()
    m = market.upper().strip()
    return [b for b in STARTER_BENCHMARKS if b.niche == n and b.market == m]
