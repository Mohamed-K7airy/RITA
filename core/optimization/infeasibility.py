"""Bilingual diagnostic helpers for Infeasibility Relaxation & Shadow Price explanations."""

from __future__ import annotations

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
