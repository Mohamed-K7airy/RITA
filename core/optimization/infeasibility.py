"""Bilingual diagnostic helpers for Infeasibility Relaxation & Shadow Price explanations."""

from __future__ import annotations

import math

from core.contracts.common import BilingualText, Currency
from core.contracts.optimization import ConstraintRelaxation, RelaxationReport


def constraint_unit_description(constraint_name: str, currency: Currency) -> BilingualText:
    """Return bilingual description of +1 unit relaxation for a named constraint."""
    cur = currency.value
    if constraint_name == "total_budget_max":
        return BilingualText(
            en=f"Extra net profit per +1 {cur} increase in monthly ad budget",
            ar=f"الزيادة في صافي الربح لكل +1 {cur} إضافية في ميزانية الإعلانات الشهرية",
        )
    if constraint_name == "working_capital_limit":
        return BilingualText(
            en=f"Extra net profit per +1 {cur} increase in available working capital",
            ar=f"الزيادة في صافي الربح لكل +1 {cur} إضافية في السيولة / رأس المال العامل",
        )
    if constraint_name == "monthly_fulfilment_capacity_orders":
        return BilingualText(
            en="Extra net profit per +1 order/month increase in fulfilment capacity",
            ar="الزيادة في صافي الربح لكل +1 طلب شهري إضافي في طاقة التجهيز والشحن",
        )
    if constraint_name.startswith("channel_max:"):
        cid = constraint_name.split(":", 1)[1]
        return BilingualText(
            en=f"Extra net profit per +1 {cur} increase in spend cap for channel '{cid}'",
            ar=f"الزيادة في صافي الربح لكل +1 {cur} زيادة في سقف الإنفاق لقناة '{cid}'",
        )
    # --- Model #2: Pricing, Bundles & Product Mix ---------------------------
    if constraint_name == "min_gross_margin_ratio":
        return BilingualText(
            en=(
                "Extra contribution margin per +1 percentage point (0.01) lower minimum "
                "gross-margin floor"
            ),
            ar=(
                "الزيادة في هامش المساهمة لكل نقطة مئوية واحدة (0.01) أقل في الحد الأدنى "
                "لهامش الربح الإجمالي"
            ),
        )
    if constraint_name.startswith("inventory_limit:"):
        sku = constraint_name.split(":", 1)[1]
        return BilingualText(
            en=f"Extra contribution margin per +1 unit of stock for SKU '{sku}'",
            ar=f"الزيادة في هامش المساهمة لكل وحدة مخزون إضافية من الصنف '{sku}'",
        )
    # --- Model #3: Inventory Reorder & Cashflow -----------------------------
    if constraint_name == "storage_capacity_units":
        return BilingualText(
            en="Extra expected gross profit per +1 extra storage unit",
            ar="الزيادة في الربح الإجمالي المتوقع لكل وحدة مساحة تخزين إضافية",
        )
    if constraint_name.startswith("supplier_moq:"):
        sku = constraint_name.split(":", 1)[1]
        return BilingualText(
            en=f"Expected profit unlocked by lowering the supplier MOQ of SKU '{sku}' by 1 unit",
            ar=(
                f"الربح المتوقع المتحقق من خفض الحد الأدنى لطلب المورد للصنف '{sku}' "
                "بوحدة واحدة"
            ),
        )
    if constraint_name.startswith("max_order_qty:"):
        sku = constraint_name.split(":", 1)[1]
        return BilingualText(
            en=f"Extra expected gross profit per +1 unit of order cap for SKU '{sku}'",
            ar=f"الزيادة في الربح الإجمالي المتوقع لكل وحدة إضافية في سقف الطلب للصنف '{sku}'",
        )
    # --- Model #4: Sales & CS Capacity Allocation ---------------------------
    if constraint_name == "total_weekly_hours":
        return BilingualText(
            en="Extra realized margin per +1 additional team hour per week",
            ar="الزيادة في الهامش المتحقق لكل ساعة عمل إضافية أسبوعيًا للفريق",
        )
    if constraint_name.startswith("task_max:"):
        tid = constraint_name.split(":", 1)[1]
        return BilingualText(
            en=f"Extra realized margin per +1 extra hour allowed for task '{tid}'",
            ar=f"الزيادة في الهامش المتحقق لكل ساعة إضافية مسموح بها للمهمة '{tid}'",
        )
    if constraint_name.startswith("task_min:"):
        tid = constraint_name.split(":", 1)[1]
        return BilingualText(
            en=f"Realized margin lost per +1 hour of mandatory minimum for task '{tid}'",
            ar=f"الهامش المتحقق المفقود لكل ساعة إضافية من الحد الأدنى الإلزامي للمهمة '{tid}'",
        )
    return BilingualText(
        en=f"Marginal objective impact per +1 unit of '{constraint_name}'",
        ar=f"الأثر الحدي على صافي الربح لكل +1 وحدة من القيد '{constraint_name}'",
    )


def build_constraint_relaxation(
    *,
    constraint_name: str,
    current_limit: float,
    required_relaxation: float,
    currency: Currency,
) -> ConstraintRelaxation:
    """Create a bilingual, human-actionable relaxation recommendation."""
    cur = currency.value
    delta = round(required_relaxation, 2)
    suggested = round(current_limit + required_relaxation, 2)

    if constraint_name == "total_budget_max":
        explanation = BilingualText(
            en=(
                f"Increase monthly ad budget by at least {delta:,.2f} {cur} "
                f"(from {current_limit:,.2f} to {suggested:,.2f} {cur})."
            ),
            ar=(
                f"ارفع ميزانية الإعلانات الشهرية بمقدار لا يقل عن {delta:,.2f} {cur} "
                f"(من {current_limit:,.2f} إلى {suggested:,.2f} {cur})."
            ),
        )
    elif constraint_name == "working_capital_limit":
        explanation = BilingualText(
            en=(
                f"Increase available working capital by at least {delta:,.2f} {cur} "
                f"(from {current_limit:,.2f} to {suggested:,.2f} {cur})."
            ),
            ar=(
                f"ارفع السيولة المتاحة (رأس المال العامل) بمقدار لا يقل عن {delta:,.2f} {cur} "
                f"(من {current_limit:,.2f} إلى {suggested:,.2f} {cur})."
            ),
        )
    elif constraint_name == "monthly_fulfilment_capacity_orders":
        explanation = BilingualText(
            en=(
                f"Expand monthly fulfilment capacity by at least {delta:,.1f} orders "
                f"(from {current_limit:,.1f} to {suggested:,.1f} orders/month)."
            ),
            ar=(
                f"ارفع طاقة التجهيز والشحن الشهرية بمقدار لا يقل عن {delta:,.1f} طلب "
                f"(من {current_limit:,.1f} إلى {suggested:,.1f} طلب شهريًا)."
            ),
        )
    elif constraint_name.startswith("inventory_limit:"):
        sku = constraint_name.split(":", 1)[1]
        explanation = BilingualText(
            en=(
                f"Add at least {delta:,.0f} units of stock for SKU '{sku}' "
                f"(from {current_limit:,.0f} to {suggested:,.0f} units)."
            ),
            ar=(
                f"وفّر على الأقل {delta:,.0f} وحدة مخزون إضافية من الصنف '{sku}' "
                f"(من {current_limit:,.0f} إلى {suggested:,.0f} وحدة)."
            ),
        )
    elif constraint_name == "storage_capacity_units":
        explanation = BilingualText(
            en=(
                f"Add at least {delta:,.0f} storage units "
                f"(from {current_limit:,.0f} to {suggested:,.0f} units)."
            ),
            ar=(
                f"وفّر على الأقل {delta:,.0f} وحدة مساحة تخزين إضافية "
                f"(من {current_limit:,.0f} إلى {suggested:,.0f} وحدة)."
            ),
        )
    elif constraint_name == "total_weekly_hours":
        explanation = BilingualText(
            en=(
                f"Add at least {delta:,.2f} team hours per week "
                f"(from {current_limit:,.2f} to {suggested:,.2f} hours/week)."
            ),
            ar=(
                f"أضف على الأقل {delta:,.2f} ساعة عمل أسبوعيًا للفريق "
                f"(من {current_limit:,.2f} إلى {suggested:,.2f} ساعة أسبوعيًا)."
            ),
        )
    elif constraint_name.startswith("task_max:"):
        tid = constraint_name.split(":", 1)[1]
        explanation = BilingualText(
            en=(
                f"Allow at least {delta:,.2f} extra hours per week for task '{tid}' "
                f"(from {current_limit:,.2f} to {suggested:,.2f} hours)."
            ),
            ar=(
                f"اسمح بـ {delta:,.2f} ساعة إضافية على الأقل أسبوعيًا للمهمة '{tid}' "
                f"(من {current_limit:,.2f} إلى {suggested:,.2f} ساعة)."
            ),
        )
    elif constraint_name == "target_min_net_profit":
        # Note: here required_relaxation is the unavoidable profit shortfall
        achievable = round(current_limit - required_relaxation, 2)
        explanation = BilingualText(
            en=(
                f"Even with relaxed budget/capacity limits, maximum achievable profit across "
                f"current channel ceilings is {achievable:,.2f} {cur} "
                f"(shortfall of {delta:,.2f} {cur} below target {current_limit:,.2f} {cur})."
            ),
            ar=(
                f"حتى مع توسيع حدود الميزانية والطاقة، أقصى ربح ممكن ضمن سقوف القنوات الحالية هو "
                f"{achievable:,.2f} {cur} (فجوة {delta:,.2f} {cur} عن الهدف "
                f"{current_limit:,.2f} {cur})."
            ),
        )
        return ConstraintRelaxation(
            constraint_name=constraint_name,
            current_limit=round(current_limit, 2),
            required_relaxation=delta,
            suggested_new_limit=achievable,
            explanation=explanation,
        )
    else:
        explanation = BilingualText(
            en=(
                f"Relax '{constraint_name}' by {delta:,.2f} "
                f"(from {current_limit:,.2f} to {suggested:,.2f})."
            ),
            ar=(
                f"توسيع القيد '{constraint_name}' بمقدار {delta:,.2f} "
                f"(من {current_limit:,.2f} إلى {suggested:,.2f})."
            ),
        )

    return ConstraintRelaxation(
        constraint_name=constraint_name,
        current_limit=round(current_limit, 2),
        required_relaxation=delta,
        suggested_new_limit=suggested,
        explanation=explanation,
    )


def build_floor_relaxation(
    *,
    constraint_name: str,
    current_floor: float,
    required_reduction: float,
    currency: Currency,
    kind: str = "ratio",
) -> ConstraintRelaxation:
    """Create a bilingual relaxation for a *lower bound* (floor) constraint.

    A floor is relaxed by moving it **down**, so `suggested_new_limit` is smaller than
    `current_limit` -- the opposite direction of every ceiling in this module.
    `kind` selects number formatting: ``ratio`` (0.28 -> 28.00%), ``hours`` or ``currency``.
    """
    delta = round(required_reduction, 4)
    # A relaxed floor must land *at or below* the level that actually becomes feasible, so
    # the suggestion is rounded down, never to the nearest value.
    suggested = math.floor(max(0.0, current_floor - required_reduction) * 1e6) / 1e6

    if kind == "ratio":
        pct_cur = current_floor * 100.0
        pct_delta = delta * 100.0
        pct_sug = suggested * 100.0
        explanation = BilingualText(
            en=(
                f"Lower the minimum gross-margin floor by at least {pct_delta:,.2f} percentage "
                f"points (from {pct_cur:,.2f}% to {pct_sug:,.2f}%)."
            ),
            ar=(
                f"اخفض الحد الأدنى لهامش الربح الإجمالي بمقدار لا يقل عن {pct_delta:,.2f} نقطة "
                f"مئوية (من {pct_cur:,.2f}% إلى {pct_sug:,.2f}%)."
            ),
        )
        return ConstraintRelaxation(
            constraint_name=constraint_name,
            current_limit=round(current_floor, 6),
            required_relaxation=delta,
            suggested_new_limit=suggested,
            explanation=explanation,
        )

    if kind == "units":
        explanation = BilingualText(
            en=(
                f"Lower the supplier minimum order quantity by at least {delta:,.0f} units "
                f"(from {current_floor:,.0f} to {suggested:,.0f} units), or raise the maximum "
                f"order quantity by the same amount."
            ),
            ar=(
                f"اخفض الحد الأدنى لطلب المورد بمقدار لا يقل عن {delta:,.0f} وحدة "
                f"(من {current_floor:,.0f} إلى {suggested:,.0f} وحدة)، أو ارفع أقصى كمية "
                "مسموح بطلبها بنفس المقدار."
            ),
        )
        return ConstraintRelaxation(
            constraint_name=constraint_name,
            current_limit=round(current_floor, 2),
            required_relaxation=round(delta, 2),
            suggested_new_limit=round(suggested, 2),
            explanation=explanation,
        )

    if kind == "hours":
        explanation = BilingualText(
            en=(
                f"Lower the mandatory minimum by at least {delta:,.2f} hours/week "
                f"(from {current_floor:,.2f} to {suggested:,.2f} hours/week)."
            ),
            ar=(
                f"اخفض الحد الأدنى الإلزامي بمقدار لا يقل عن {delta:,.2f} ساعة أسبوعيًا "
                f"(من {current_floor:,.2f} إلى {suggested:,.2f} ساعة أسبوعيًا)."
            ),
        )
    else:
        cur = currency.value
        explanation = BilingualText(
            en=(
                f"Lower '{constraint_name}' by at least {delta:,.2f} {cur} "
                f"(from {current_floor:,.2f} to {suggested:,.2f} {cur})."
            ),
            ar=(
                f"اخفض '{constraint_name}' بمقدار لا يقل عن {delta:,.2f} {cur} "
                f"(من {current_floor:,.2f} إلى {suggested:,.2f} {cur})."
            ),
        )

    return ConstraintRelaxation(
        constraint_name=constraint_name,
        current_limit=round(current_floor, 2),
        required_relaxation=round(delta, 2),
        suggested_new_limit=round(suggested, 2),
        explanation=explanation,
    )


def build_target_infeasible_report(
    *,
    target_profit: float,
    best_achievable: float,
    relaxations: list[ConstraintRelaxation],
    currency: Currency,
) -> RelaxationReport:
    """Assemble bilingual report when user's profit target exceeds current feasible optimum."""
    cur = currency.value
    return RelaxationReport(
        reason=BilingualText(
            en=(
                f"Target monthly net profit of {target_profit:,.2f} {cur} is not feasible under "
                f"current constraints; the maximum achievable net profit today is "
                f"{best_achievable:,.2f} {cur}."
            ),
            ar=(
                f"هدف صافي الربح الشهري ({target_profit:,.2f} {cur}) غير قابل للتحقق ضمن القيود "
                f"الحالية؛ أقصى صافي ربح ممكن حاليًا هو {best_achievable:,.2f} {cur}."
            ),
        ),
        target_requested=round(target_profit, 2),
        best_achievable_without_relaxation=round(best_achievable, 2),
        relaxations=relaxations,
    )


def build_structural_infeasible_report(
    *,
    relaxations: list[ConstraintRelaxation],
) -> RelaxationReport:
    """Assemble bilingual report when mandatory channel minimums exceed resource ceilings."""
    return RelaxationReport(
        reason=BilingualText(
            en=(
                "The mandatory minimum channel spends conflict with current budget, working "
                "capital, or fulfilment capacity limits. Below are the minimum adjustments needed."
            ),
            ar=(
                "الحدود الدنيا الإلزامية للإنفاق على القنوات تتعارض مع حدود الميزانية أو السيولة "
                "أو طاقة التجهيز الحالية. فيما يلي أقل تعديلات مطلوبة لجعل الخطة ممكنة."
            ),
        ),
        relaxations=relaxations,
    )
