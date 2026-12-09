"""Bilingual Diagnostic Question Bank (`core/diagnostic/question_bank.py` — Owner: خيري).

Covers all 18 `CanonicalFactKey` entries with highest-leverage prioritization so
Rita asks only for missing business metrics in clear English or Arabic.
"""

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
    CanonicalFactKey.COD_FEE_PER_ORDER: BilingualText(
        en="How much do you pay in Cash-on-Delivery (COD) collection fees per order?",
        ar="كم رسوم تحصيل الدفع عند الاستلام (COD) على الطلب الواحد؟",
    ),
    CanonicalFactKey.COD_RETURN_RATE: BilingualText(
        en="What percentage of your COD orders are returned or cancelled before delivery?",
        ar="ما هي نسبة المرتجعات في طلبات الدفع عند الاستلام (مثال: 20%)؟",
    ),
    CanonicalFactKey.RETURN_SHIPPING_LOSS: BilingualText(
        en="How much shipping cost do you lose on each returned order?",
        ar="كم تكلفة الشحن اللي بتخسرها في كل طلب مرتجع؟",
    ),
    CanonicalFactKey.MONTHLY_ORDERS: BilingualText(
        en="Roughly how many total orders do you receive per month?",
        ar="تقريبًا كم إجمالي عدد الطلبات الشهري عندك حاليًا؟",
    ),
    CanonicalFactKey.WEEKLY_FULFILMENT_CAPACITY: BilingualText(
        en="What is the maximum number of orders your team can pack and ship per week?",
        ar="ما أقصى عدد طلبات يقدر فريقك يجهزها ويشحنها أسبوعيًا؟",
    ),
    CanonicalFactKey.MONTHLY_FULFILMENT_CAPACITY: BilingualText(
        en="What is your maximum monthly order fulfilment and shipping capacity?",
        ar="ما أقصى طاقة تجهيز وشحن شهرية (عدد طلبات) لمشروعك؟",
    ),
    CanonicalFactKey.AVAILABLE_WORKING_CAPITAL: BilingualText(
        en="How much liquid working capital do you have available for ads and stock this month?",
        ar="كم السيولة النقدية المتاحة (رأس المال العامل) لتمويل الإعلانات والبضاعة هذا الشهر؟",
    ),
    CanonicalFactKey.FIXED_MONTHLY_COSTS: BilingualText(
        en="What are your fixed monthly operating costs (rent, salaries, software)?",
        ar="كم إجمالي المصاريف الشهرية الثابتة (إيجار، مرتبات، اشتراكات)؟",
    ),
    CanonicalFactKey.TARGET_MONTHLY_NET_PROFIT: BilingualText(
        en="What is your target monthly net profit?",
        ar="ما هو صافي الربح الشهري المستهدف اللي عايز توصل له؟",
    ),
    CanonicalFactKey.GROSS_MARGIN_RATIO: BilingualText(
        en="What is your overall gross profit margin percentage?",
        ar="كم نسبة هامش الربح الإجمالي عندك تقريبًا (مثال: 45%)؟",
    ),
    CanonicalFactKey.REPEAT_PURCHASE_RATE: BilingualText(
        en="What percentage of your customers come back for a repeat purchase?",
        ar="كم نسبة العملاء اللي بيرجعوا يشتروا منك تاني (معدل إعادة الشراء)؟",
    ),
    CanonicalFactKey.BLENDED_CAC: BilingualText(
        en="What is your average customer acquisition cost (Blended CAC) across channels?",
        ar="كم متوسط تكلفة اكتساب العميل الواحد (CAC) عبر قنواتك؟",
    ),
    CanonicalFactKey.BLENDED_ROAS: BilingualText(
        en="What is your current blended Return on Ad Spend (ROAS), e.g., 3.5x?",
        ar="كم متوسط العائد على الإنفاق الإعلاني (ROAS) حاليًا (مثال: 3.5)؟",
    ),
    CanonicalFactKey.SALES_TEAM_WEEKLY_HOURS: BilingualText(
        en="How many total hours per week does your sales/support team have for follow-ups?",
        ar="كم إجمالي ساعات عمل فريق المبيعات والمتابعة في الأسبوع؟",
    ),
}

# Highest-leverage financial & OR inputs first, followed by operational constraints & advanced KPIs.
DIAGNOSTIC_PRIORITY_ORDER: tuple[CanonicalFactKey, ...] = (
    CanonicalFactKey.AVG_ORDER_VALUE,
    CanonicalFactKey.COGS_PER_ORDER,
    CanonicalFactKey.MONTHLY_AD_BUDGET,
    CanonicalFactKey.COD_RETURN_RATE,
    CanonicalFactKey.MONTHLY_ORDERS,
    CanonicalFactKey.SHIPPING_COST_PER_ORDER,
    CanonicalFactKey.WEEKLY_FULFILMENT_CAPACITY,
    CanonicalFactKey.MONTHLY_FULFILMENT_CAPACITY,
    CanonicalFactKey.AVAILABLE_WORKING_CAPITAL,
    CanonicalFactKey.FIXED_MONTHLY_COSTS,
    CanonicalFactKey.COD_FEE_PER_ORDER,
    CanonicalFactKey.RETURN_SHIPPING_LOSS,
    CanonicalFactKey.TARGET_MONTHLY_NET_PROFIT,
    CanonicalFactKey.BLENDED_CAC,
    CanonicalFactKey.BLENDED_ROAS,
    CanonicalFactKey.GROSS_MARGIN_RATIO,
    CanonicalFactKey.REPEAT_PURCHASE_RATE,
    CanonicalFactKey.SALES_TEAM_WEEKLY_HOURS,
)

_PRIORITY_INDEX: dict[str, int] = {k.value: i for i, k in enumerate(DIAGNOSTIC_PRIORITY_ORDER)}


def prioritize_missing_facts(missing_keys: list[str]) -> list[str]:
    """Deduplicate and order missing fact keys by business/OR leverage."""
    seen: set[str] = set()
    unique: list[str] = []
    for key in missing_keys:
        if key not in seen:
            seen.add(key)
            unique.append(key)
    return sorted(unique, key=lambda k: _PRIORITY_INDEX.get(k, len(_PRIORITY_INDEX)))


def get_next_diagnostic_questions(
    missing_keys: list[str],
    locale: Locale,
    *,
    limit: int = 3,
    prioritize: bool = False,
) -> list[tuple[str, str]]:
    """Return localized diagnostic questions for missing canonical facts.

    Preserves caller order by default (`prioritize=False`) and sorts by
    `DIAGNOSTIC_PRIORITY_ORDER` when `prioritize=True`.
    """
    ordered_keys = prioritize_missing_facts(missing_keys) if prioritize else missing_keys
    out: list[tuple[str, str]] = []
    seen: set[str] = set()

    for raw_key in ordered_keys:
        if raw_key in seen:
            continue
        seen.add(raw_key)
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
