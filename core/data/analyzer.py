"""Client Sales CSV/Excel Analyzer (`core/data/analyzer.py` — Owner: جشوا).

Implements `DataAnalyzerProtocol` from `core/contracts/protocols.py`.
Computes aggregate-only metrics (AOV, return rate, per-SKU contribution margin)
with niche benchmarks and zero customer PII retention.

Ingestion: Polars reads both CSV and Excel (`.xlsx` / `.xlsm`). Every column is read as
text first, so the number cleaning below decides what a value means, not the cell type
Excel happened to store. Real exports are messy: `"1,240.00"`, `"١٬٢٤٠"`, `"1,200 ج.م"`,
blank quantities and dd/mm/yyyy dates typed as text all show up in Egyptian store files.
"""

from __future__ import annotations

import io
import re
from collections import defaultdict

import polars as pl

from core.contracts.common import Currency, FactUnit, ProvenanceType
from core.contracts.data import DataAnalysisResult, SKUContributionMargin
from core.contracts.facts import CanonicalFactKey, Fact
from core.data.benchmarks import get_benchmarks_for_niche

# --------------------------------------------------------------------------------------
# 1) Columns: what we must drop, and every client header name we accept
# --------------------------------------------------------------------------------------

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

# Headers that are customer-identifying but not spelled exactly like a hint above
# ("رقم الموبايل", "Customer Phone", "e-mail address", ...). Matched as substrings.
PII_COLUMN_SUBSTRINGS = (
    "phone",
    "mobile",
    "whatsapp",
    "email",
    "e-mail",
    "address",
    "customer name",
    "customer phone",
    "customer mobile",
    "client name",
    "اسم العميل",
    "رقم العميل",
    "تليفون",
    "هاتف",
    "موبايل",
    "جوال",
    "ايميل",
    "بريد",
    "عنوان",
)

# Column alias map (extend with Polars schema normalizer).
# Keys are matched after `_normalize_header`, so hamza/taa-marbuta/underscore spelling
# differences do not matter: "الإجمالي" and "الاجمالي" and "اجمالي الطلب" all hit
# `order_total`, and "Unit_Cost" hits `cogs`.
COLUMN_ALIASES: dict[str, str] = {
    # -- order total (the line/order amount used for AOV and gross revenue) ----------
    "order_total": "order_total",
    "total": "order_total",
    "aov": "order_total",
    "order value": "order_total",
    "order amount": "order_total",
    "line total": "order_total",
    "line_total": "order_total",
    "total amount": "order_total",
    "grand total": "order_total",
    "subtotal": "order_total",
    "net total": "order_total",
    "revenue": "order_total",
    "اجمالي الطلب": "order_total",
    "الإجمالي": "order_total",
    "الاجمالي": "order_total",
    "إجمالي الطلب": "order_total",
    "اجمالي الفاتورة": "order_total",
    "إجمالي الفاتورة": "order_total",
    "قيمة الطلب": "order_total",
    "المبلغ الإجمالي": "order_total",
    "مبلغ الفاتورة": "order_total",
    "الصافي": "order_total",
    # -- SKU -------------------------------------------------------------------------
    "sku": "sku",
    "product_sku": "sku",
    "product sku": "sku",
    "sku code": "sku",
    "item sku": "sku",
    "variant sku": "sku",
    "item code": "sku",
    "product code": "sku",
    "كود الصنف": "sku",
    "كود المنتج": "sku",
    "رمز المنتج": "sku",
    "كود القطعة": "sku",
    # -- quantity --------------------------------------------------------------------
    "qty": "qty",
    "quantity": "qty",
    "units": "qty",
    "pieces": "qty",
    "item quantity": "qty",
    "الكمية": "qty",
    "كمية": "qty",
    "العدد": "qty",
    "عدد القطع": "qty",
    # -- unit cost of goods ----------------------------------------------------------
    "cogs": "cogs",
    "unit_cost": "cogs",
    "unit cost": "cogs",
    "cost": "cogs",
    "cost per unit": "cogs",
    "unit cogs": "cogs",
    "purchase cost": "cogs",
    "تكلفة البضاعة": "cogs",
    "تكلفة الوحدة": "cogs",
    "سعر التكلفة": "cogs",
    "تكلفة المنتج": "cogs",
    "تكلفة الشراء": "cogs",
    # -- shipping --------------------------------------------------------------------
    "shipping": "shipping",
    "shipping_cost": "shipping",
    "shipping cost": "shipping",
    "shipping fee": "shipping",
    "delivery fee": "shipping",
    "الشحن": "shipping",
    "تكلفة الشحن": "shipping",
    "مصاريف الشحن": "shipping",
    # -- order / return status -------------------------------------------------------
    "status": "status",
    "order_status": "status",
    "order status": "status",
    "return status": "status",
    "is_returned": "status",
    "returned": "status",
    "حالة الطلب": "status",
    "حالة الأوردر": "status",
    "الحالة": "status",
    "حالة الاسترجاع": "status",
    "تم الاسترجاع": "status",
    "استرجاع": "status",
    "مرتجع": "status",
}

# Values in the status column that mean "this line came back".
# "نعم" / "yes" cover files with a yes-no "returned?" flag instead of an order status.
_RETURNED_STATUSES = frozenset(
    {"returned", "cancelled", "canceled", "rto", "مرتجع", "ملغي", "نعم", "yes", "true"}
)

_ARABIC_FOLD = str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ى": "ي", "ة": "ه", "ـ": ""})
_ARABIC_DIACRITICS_RE = re.compile(r"[\u064b-\u0652\u0670]")
_HEADER_PUNCT_RE = re.compile(r"[_\-./\\()[\]:،,؟?!]+")
_SPACES_RE = re.compile(r"\s+")


def _normalize_header(name: object) -> str:
    """Fold a client header into a comparable key (case, hamza, taa marbuta, punctuation)."""
    text = str(name).replace("\ufeff", "").strip().lower().translate(_ARABIC_FOLD)
    text = _ARABIC_DIACRITICS_RE.sub("", text)
    return _SPACES_RE.sub(" ", _HEADER_PUNCT_RE.sub(" ", text)).strip()


_ALIAS_LOOKUP: dict[str, str] = {_normalize_header(k): v for k, v in COLUMN_ALIASES.items()}
_PII_EXACT: frozenset[str] = frozenset(_normalize_header(h) for h in PII_COLUMN_HINTS)
_PII_PARTS: tuple[str, ...] = tuple(_normalize_header(s) for s in PII_COLUMN_SUBSTRINGS)


def _is_pii_header(header: object) -> bool:
    """True when a column holds customer-identifying data and must never be read."""
    key = _normalize_header(header)
    return key in _PII_EXACT or any(part in key for part in _PII_PARTS)


def _map_columns(headers: list[str], pii_columns: list[str]) -> dict[str, str]:
    """Map raw header -> canonical field, skipping PII. First header wins on duplicates."""
    column_map: dict[str, str] = {}
    claimed: set[str] = set()
    for header in headers:
        if header in pii_columns:
            continue
        canonical = _ALIAS_LOOKUP.get(_normalize_header(header))
        if canonical is None or canonical in claimed:
            continue
        column_map[header] = canonical
        claimed.add(canonical)
    return column_map


# --------------------------------------------------------------------------------------
# 2) Numbers: Arabic-Indic digits, currency symbols, thousands separators, "(500)"
# --------------------------------------------------------------------------------------

_ARABIC_INDIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")
_EXTENDED_ARABIC_INDIC_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹", "0123456789")
_CURRENCY_NOISE_RE = re.compile(
    r"(?i)(egp|usd|sar|aed|eur|le\b|جنيه|ريال|درهم|ج\.?\s?م|جنية)"
)
_PLAIN_NUMBER_RE = re.compile(r"^(?:\d+(?:\.\d+)?|\.\d+)$")


def _parse_number(raw: object) -> float | None:
    """Parse one cell to float, or None when it is not a number.

    Handles what Egyptian store exports actually contain: "1,240.00", "١٬٢٤٠٫٥٠",
    "1 200", "1,200 ج.م", "EGP 1200", "(500)" for negatives, "500-", "" and "-".
    Never raises: an unreadable cell becomes None so the caller can skip it instead
    of inventing a value.
    """
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        return float(raw)

    text = str(raw).strip()
    if not text:
        return None
    text = text.translate(_ARABIC_INDIC_DIGITS).translate(_EXTENDED_ARABIC_INDIC_DIGITS)
    text = text.replace("٫", ".").replace("٬", "")
    text = _CURRENCY_NOISE_RE.sub("", text)
    text = text.replace("%", "")

    negative = False
    if text.startswith("(") and text.endswith(")"):
        negative = True
        text = text[1:-1]
    for space in (",", " ", "\u00a0", "\u202f"):
        text = text.replace(space, "")
    text = text.strip()
    if text.endswith("-"):
        negative = True
        text = text[:-1]
    if text.startswith("+"):
        text = text[1:]
    elif text.startswith("-"):
        negative = True
        text = text[1:]
    if not _PLAIN_NUMBER_RE.match(text):
        return None
    value = float(text)
    return -value if negative else value


# --------------------------------------------------------------------------------------
# 3) File reading: CSV and Excel both land as text columns
# --------------------------------------------------------------------------------------

_EXCEL_SUFFIXES = (".xlsx", ".xlsm")
_CSV_SUFFIXES = (".csv", ".txt")


def _read_sales_table(file_bytes: bytes, filename: str) -> pl.DataFrame:
    """Read a sales file into a Polars DataFrame with every column as text.

    Reading as text is deliberate: the analyzer, not the spreadsheet, decides how
    "1,240.00" or "١٢٣٤" becomes a number, and one dirty cell cannot change a whole
    column's type or fail the upload.
    """
    name = filename.lower()
    if name.endswith(_EXCEL_SUFFIXES):
        frame = pl.read_excel(io.BytesIO(file_bytes), infer_schema_length=0)
    elif name.endswith(_CSV_SUFFIXES):
        for encoding in ("utf-8-sig", "cp1256"):
            try:
                text = file_bytes.decode(encoding)
                break
            except UnicodeDecodeError:
                continue
        else:
            raise ValueError(f"Could not decode {filename} as UTF-8 or cp1256.")
        frame = pl.read_csv(io.StringIO(text), infer_schema_length=0)
    else:
        raise ValueError(
            f"Unsupported file type for {filename!r}. Upload a .xlsx, .xlsm or .csv file."
        )
    return frame.with_columns(pl.all().cast(pl.Utf8, strict=False))


# --------------------------------------------------------------------------------------
# 4) The analyzer
# --------------------------------------------------------------------------------------


class SalesDataAnalyzer:
    """Starter implementation of `DataAnalyzerProtocol` (Owner: جشوا).

    Provides a working baseline computing AOV, return rate, per-SKU contribution margin,
    and niche benchmarks while auditing dropped PII columns.

    TODO (جشوا):
        1. Aggregate AOV and return rate per order (via the order-id column) instead of
           per line, so multi-line exports report the real average order value.
        2. Compute `cod_return_rate` from COD orders only (needs a `payment_method`
           column and a team decision on the fallback when the column is absent).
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
        frame = _read_sales_table(file_bytes, filename)
        raw_headers = [str(column) for column in frame.columns]
        pii_dropped = [h for h in raw_headers if _is_pii_header(h)]
        column_map = _map_columns(raw_headers, pii_dropped)

        totals: list[float] = []
        returned_count = 0
        rows_processed = 0

        # Per-SKU accumulators: [units, gross_rev, cogs_sum, returned_orders, total_orders]
        sku_stats: dict[str, list[float]] = defaultdict(lambda: [0.0, 0.0, 0.0, 0.0, 0.0])

        for row in frame.iter_rows(named=True):
            values = {
                canonical: row.get(header) for header, canonical in column_map.items()
            }
            if all(value is None or str(value).strip() == "" for value in values.values()):
                continue  # blank line, common at the end of Excel exports
            rows_processed += 1

            order_total = _parse_number(values.get("order_total"))
            if order_total is not None and order_total > 0:
                totals.append(order_total)

            status = values.get("status")
            is_returned = str(status or "").strip().lower() in _RETURNED_STATUSES
            if is_returned:
                returned_count += 1

            sku = str(values.get("sku") or "").strip()
            if sku:
                qty_value = _parse_number(values.get("qty"))
                qty = int(qty_value) if qty_value is not None else 1
                unit_cogs = _parse_number(values.get("cogs")) or 0.0
                acc = sku_stats[sku]
                acc[0] += qty
                acc[1] += order_total or 0.0
                acc[2] += unit_cogs * qty
                acc[3] += 1.0 if is_returned else 0.0
                acc[4] += 1.0

        facts: list[Fact] = []
        if totals:
            order_count = len(totals)
            aov = round(sum(totals) / order_count, 2)
            # Clamped: a returned line with no total must not push a ratio fact above 1.0.
            return_rate = round(min(returned_count, order_count) / order_count, 4)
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
