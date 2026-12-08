"""Rita Client Data Analysis & Benchmarks (`core/data` — Owner: جشوا)."""

from core.data.analyzer import COLUMN_ALIASES, PII_COLUMN_HINTS, SalesDataAnalyzer
from core.data.benchmarks import STARTER_BENCHMARKS, get_benchmarks_for_niche

__all__ = [
    "COLUMN_ALIASES",
    "PII_COLUMN_HINTS",
    "STARTER_BENCHMARKS",
    "SalesDataAnalyzer",
    "get_benchmarks_for_niche",
]
