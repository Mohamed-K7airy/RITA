# core/data
**Owner:** جشوا

Polars-based `CSV`/`Excel` sales analyzer that normalizes messy columns, drops all customer PII locally, computes **AOV, return rate, and per-SKU contribution margins**, and attaches **niche benchmarks**.

## Contracts to Implement
- `DataAnalyzerProtocol` in [`core/contracts/protocols.py`](../contracts/protocols.py)
- `DataAnalysisResult`, `SKUContributionMargin`, `NicheBenchmark` in [`core/contracts/data.py`](../contracts/data.py)

## Starter Files
- `analyzer.py`: Working CSV baseline (normalizes columns, strips PII, computes AOV + return rate + per-SKU contribution margins — upgrade engine to `Polars` for CSV/Excel).
- `benchmarks.py`: Starter niche benchmarks registry.

## Acceptance Criteria
1. Drops 100% of PII columns and records `pii_columns_dropped`.
2. Computes accurate `AOV`, `cod_return_rate`, and `SKUContributionMargin` per SKU.
3. Emits valid canonical `Fact`s + `NicheBenchmark`s with full `pytest` coverage.
