"""Bilingual Diagnostic Question Bank (`core/diagnostic/question_bank.py` — Owner: خيري)."""

from __future__ import annotations

from core.contracts.common import BilingualText, Locale
from core.contracts.facts import CanonicalFactKey

DIAGNOSTIC_QUESTIONS: dict[CanonicalFactKey, BilingualText] = {
    CanonicalFactKey.MONTHLY_AD_BUDGET: BilingualText(
        en="What is your current monthly advertising budget?",
        ar="كم ميزانية الإعلانات الشهرية الحالية لمشروعك؟",
    ),
    CanonicalFactKey.AVG_ORDER_VALUE: BilingualText(
        en="What is your average order value (AOV)?",
        ar="ما هو متوسط قيمة الطلب (AOV) عندك؟",
    ),
    CanonicalFactKey.COGS_PER_ORDER: BilingualText(
        en="What is the average product cost (COGS) per order?",
        ar="كم متوسط تكلفة البضاعة (COGS) للطلب الواحد؟",
    ),
    CanonicalFactKey.SHIPPING_COST_PER_ORDER: BilingualText(
        en="How much do you pay on average for shipping per order?",
        ar="كم تكلفة الشحن المتوسطة للطلب الواحد؟",
    ),
    CanonicalFactKey.COD_RETURN_RATE: BilingualText(
        en="What percentage of your COD orders are returned or cancelled before delivery?",
        ar="ما هي نسبة المرتجعات في طلبات الدفع عند الاستلام (مثال: 20%)؟",
    ),
    CanonicalFactKey.MONTHLY_ORDERS: BilingualText(
        en="Roughly how many total orders do you receive per month?",
        ar="تقريبًا كم إجمالي عدد الطلبات الشهري عندك حاليًا؟",
    ),
    CanonicalFactKey.WEEKLY_FULFILMENT_CAPACITY: BilingualText(
        en="What is the maximum number of orders your team can pack and ship per week?",
        ar="ما أقصى عدد طلبات يقدر فريقك يجهزها ويشحنها أسبوعيًا؟",
    ),
    CanonicalFactKey.AVAILABLE_WORKING_CAPITAL: BilingualText(
        en="How much liquid working capital do you have available for ads and stock this month?",
        ar="كم السيولة النقدية المتاحة (رأس المال العامل) لتمويل الإعلانات والبضاعة هذا الشهر؟",
    ),
}


def get_next_diagnostic_questions(
    missing_keys: list[str],
    locale: Locale,
    *,
    limit: int = 3,
) -> list[tuple[str, str]]:
    """Return prioritized localized diagnostic questions for missing canonical facts."""
    out: list[tuple[str, str]] = []
    for raw_key in missing_keys:
        if len(out) >= limit:
            break
        try:
            ck = CanonicalFactKey(raw_key)
            q = DIAGNOSTIC_QUESTIONS.get(ck)
            if q is not None:
                out.append((raw_key, q.for_locale(locale)))
                continue
        except ValueError:
            pass
        fallback = (
            f"ممكن تشاركنا قيمة `{raw_key}` لمشروعك؟"
            if locale == Locale.AR
            else f"Could you share your business metric for `{raw_key}`?"
        )
        out.append((raw_key, fallback))
    return out
