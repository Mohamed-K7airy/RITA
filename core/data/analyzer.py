"""Client Sales CSV/Excel Analyzer (`core/data/analyzer.py` — Owner: جشوا).

Implements `DataAnalyzerProtocol` from `core/contracts/protocols.py`.
Computes aggregate-only metrics (AOV, return rate, per-SKU contribution margin)
with niche benchmarks and zero customer PII retention.
"""

from __future__ import annotations

import csv
import io
from collections import defaultdict

from core.contracts.common import Currency, FactUnit, ProvenanceType
from core.contracts.data import DataAnalysisResult, SKUContributionMargin
from core.contracts.facts import CanonicalFactKey, Fact
from core.data.benchmarks import get_benchmarks_for_niche

PII_COLUMN_HINTS = frozenset(
    {
        "customer_name",
        "name",
        "phone",
        "mobile",
        "email",
        "address",
        "اسم العميل",
        "رقم الهاتف",
        "تليفون",
        "موبايل",
        "العنوان",
    }
)

# Column alias normalization map (extend with Polars schema normalizer)
COLUMN_ALIASES: dict[str, str] = {
    "order_total": "order_total",
    "total": "order_total",
    "aov": "order_total",
    "اجمالي الطلب": "order_total",
    "sku": "sku",
    "product_sku": "sku",
    "كود الصنف": "sku",
    "qty": "qty",
    "quantity": "qty",
    "الكمية": "qty",
    "cogs": "cogs",
    "unit_cost": "cogs",
    "تكلفة البضاعة": "cogs",
    "shipping": "shipping",
    "shipping_cost": "shipping",
    "الشحن": "shipping",
    "status": "status",
    "order_status": "status",
    "حالة الطلب": "status",
}

_RETURNED_STATUSES = frozenset({"returned", "cancelled", "rto", "مرتجع", "ملغي"})


class SalesDataAnalyzer:
    """Starter implementation of `DataAnalyzerProtocol` (Owner: جشوا).

    Provides a working baseline computing AOV, return rate, per-SKU contribution margin,
    and niche benchmarks while auditing dropped PII columns.

    TODO (جشوا):
        1. Upgrade ingestion to `Polars` (`pl.read_csv`, `pl.read_excel`) for large, messy
           Shopify / WooCommerce / Salla / Zid / Egyptian courier exports.
        2. Expand `COLUMN_ALIASES` & dirty-number parsing (currency symbols, Arabic digits).
        3. Populate sourced niche benchmarks across e-commerce, retail, and pharmacies.
    """

    def __init__(self, default_currency: Currency = Currency.EGP, market: str = "EG") -> None:
        self.default_currency = default_currency
        self.market = market

    def analyze_sales_file(
        self,
        *,
        file_bytes: bytes,
        filename: str,
        business_id: str,
        niche: str = "ecommerce",
    ) -> DataAnalysisResult:
        if not filename.lower().endswith(".csv"):
            raise NotImplementedError(
                "TODO (جشوا): add Polars Excel (.xlsx) ingestion in `core/data/analyzer.py`."
            )

        text = file_bytes.decode("utf-8-sig")
        reader = csv.DictReader(io.StringIO(text))
        raw_headers = reader.fieldnames or []
        pii_dropped = [h for h in raw_headers if h and h.strip().lower() in PII_COLUMN_HINTS]

        totals: list[float] = []
        returned_count = 0
        rows_processed = 0

        # Per-SKU accumulators: [units, gross_rev, cogs_sum, returned_orders, total_orders]
        sku_stats: dict[str, list[float]] = defaultdict(lambda: [0.0, 0.0, 0.0, 0.0, 0.0])

        for row in reader:
            rows_processed += 1
            norm: dict[str, str] = {}
            for raw_k, raw_v in row.items():
                if not raw_k:
                    continue
                low_k = raw_k.strip().lower()
                if low_k in PII_COLUMN_HINTS:
                    continue
                canonical_col = COLUMN_ALIASES.get(low_k)
                if canonical_col:
                    norm[canonical_col] = (raw_v or "").strip()

            raw_total = norm.get("order_total")
            order_total = float(raw_total.replace(",", "")) if raw_total else 0.0
            if order_total > 0:
                totals.append(order_total)

            is_returned = norm.get("status", "").lower() in _RETURNED_STATUSES
            if is_returned:
                returned_count += 1

            sku = norm.get("sku")
            if sku:
                qty = int(float(norm.get("qty") or "1"))
                unit_cogs = float((norm.get("cogs") or "0").replace(",", ""))
                acc = sku_stats[sku]
                acc[0] += qty
                acc[1] += order_total
                acc[2] += unit_cogs * qty
                acc[3] += 1.0 if is_returned else 0.0
                acc[4] += 1.0

        facts: list[Fact] = []
        if totals:
            order_count = len(totals)
            aov = round(sum(totals) / order_count, 2)
            return_rate = round(returned_count / order_count, 4)
            facts = [
                Fact(
                    business_id=business_id,
                    key=CanonicalFactKey.MONTHLY_ORDERS.value,
                    value=order_count,
                    unit=FactUnit.COUNT,
                    provenance_type=ProvenanceType.USER_DATA,
                    source_ref=f"Uploaded file: {filename} (local aggregate)",
                ),
                Fact(
                    business_id=business_id,
                    key=CanonicalFactKey.AVG_ORDER_VALUE.value,
                    value=aov,
                    unit=FactUnit.CURRENCY,
                    currency=self.default_currency,
                    provenance_type=ProvenanceType.USER_DATA,
                    source_ref=f"Uploaded file: {filename} (local aggregate)",
                ),
                Fact(
                    business_id=business_id,
                    key=CanonicalFactKey.COD_RETURN_RATE.value,
                    value=return_rate,
                    unit=FactUnit.RATIO,
                    provenance_type=ProvenanceType.USER_DATA,
                    source_ref=f"Uploaded file: {filename} (local aggregate)",
                ),
            ]

        sku_margins: list[SKUContributionMargin] = []
        for sku_id, (units, rev, cogs_sum, ret_cnt, ord_cnt) in sorted(sku_stats.items()):
            sku_rr = round(ret_cnt / max(ord_cnt, 1.0), 4)
            delivered_rev = rev * (1.0 - sku_rr)
            delivered_cogs = cogs_sum * (1.0 - sku_rr)
            total_cm = round(delivered_rev - delivered_cogs, 2)
            cm_per_unit = round(total_cm / max(units, 1.0), 2)
            sku_margins.append(
                SKUContributionMargin(
                    sku=sku_id,
                    units_sold=int(units),
                    gross_revenue=round(rev, 2),
                    cogs_total=round(cogs_sum, 2),
                    return_rate=sku_rr,
                    contribution_margin_per_unit=cm_per_unit,
                    total_contribution_margin=total_cm,
                )
            )

        return DataAnalysisResult(
            business_id=business_id,
            filename=filename,
            currency=self.default_currency,
            rows_processed=rows_processed,
            pii_columns_dropped=pii_dropped,
            facts=facts,
            sku_margins=sku_margins,
            matched_benchmarks=get_benchmarks_for_niche(niche, market=self.market),
        )
