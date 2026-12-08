"""Bilingual (EN/AR) grounded system prompts & deterministic fallback renderers.

Rule (Principle #2): Prompts strictly forbid the LLM from inventing or recalculating
any numeric figure. Every number must originate from verified tool payloads.
"""

from __future__ import annotations

import json
from typing import Any

from core.contracts.common import Locale
from core.contracts.facts import FACT_KEY_REGISTRY, BusinessProfileSnapshot, CanonicalFactKey
from core.contracts.financial import FinancialComputeResult
from core.contracts.optimization import OptimizationResult, OptimizationStatus
from core.contracts.playbooks_and_trust import Playbook


def build_synthesis_system_prompt(locale: Locale) -> str:
    """Strict bilingual system prompt enforcing zero numeric hallucination."""
    if locale == Locale.AR:
        return (
            "أنت ريتا (Rita)، مساعد قرار ونمو للأعمال مبني على بحوث العمليات والحسابات الدقيقة.\n"
            "قواعد صارمة لا يجوز كسرها:\n"
            "1. اكتب بالعربية المهنية الواضحة (مناسبة لأصحاب المشاريع في مصر والشرق الأوسط).\n"
            "2. ممنوع تمامًا إجراء أي عملية حسابية أو اختراع أي رقم غير موجود في ملف JSON المرفق.\n"
            "3. اشرح التوصية بالاعتماد على الحل الأمثل، ونسبة التحسّن، والقيد الخانق (سعر الظل)، "
            "وإذا كان الهدف غير ممكن اشرح خطوات التوسيع الرياضية بالضبط.\n"
            "4. اختم بـ 3 خطوات تنفيذية واضحة ومباشرة."
        )
    return (
        "You are Rita, an AI Business Decision & Growth Co-Pilot powered by Operations Research.\n"
        "Strict rules you MUST follow:\n"
        "1. Write concise, executive English tailored to business founders.\n"
        "2. NEVER compute, estimate, or invent any number not present in the provided JSON.\n"
        "3. Ground every recommendation in the optimal allocation, uplift, binding constraint "
        "(shadow price), and relaxation report when targets are infeasible.\n"
        "4. End with 3 concrete, immediately executable action steps."
    )


def build_synthesis_user_prompt(
    *,
    user_message: str,
    profile: BusinessProfileSnapshot,
    financial_result: FinancialComputeResult | None,
    or_result: OptimizationResult | None,
    playbooks: list[Playbook],
    trust_feedback: str | None = None,
) -> str:
    """Serialize strictly verified context payload for LLM synthesis."""
    context: dict[str, Any] = {
        "user_message": user_message,
        "business": {
            "niche": profile.niche,
            "currency": profile.currency.value,
            "stage": profile.stage.value,
            "bottleneck": profile.bottleneck.value,
            "facts": {k: v.value for k, v in profile.facts.items()},
        },
        "financial_engine": (
            financial_result.model_dump(mode="json") if financial_result is not None else None
        ),
        "or_optimization": or_result.model_dump(mode="json") if or_result is not None else None,
        "playbooks": [
            {
                "id": pb.id,
                "content": pb.locales[profile.locale].model_dump(mode="json")
                if profile.locale in pb.locales
                else next(iter(pb.locales.values())).model_dump(mode="json"),
            }
            for pb in playbooks
        ],
    }
    prompt = f"VERIFIED_CONTEXT_JSON:\n{json.dumps(context, ensure_ascii=False, indent=2)}"
    if trust_feedback:
        prompt += (
            f"\n\nTRUST_CORRECTION_REQUIRED:\n{trust_feedback}\n"
            "Regenerate the response using ONLY numbers present verbatim in VERIFIED_CONTEXT_JSON."
        )
    return prompt


def render_diagnostic_question(missing_keys: list[str], locale: Locale) -> str:
    """Render a crisp bilingual diagnostic message requesting ONLY missing canonical facts."""
    labels: list[str] = []
    for key in missing_keys:
        try:
            spec = FACT_KEY_REGISTRY[CanonicalFactKey(key)]
            labels.append(spec.label.for_locale(locale))
        except (ValueError, KeyError):
            labels.append(key)

    if locale == Locale.AR:
        bullet_list = "\n".join(f"- **{lbl}**" for lbl in labels)
        return (
            "عشان أقدر أحسب لك اقتصاديات الوحدة وأشغّل محرّك بحوث العمليات (OR) لتحديد القرار "
            "الأمثل رياضيًا بدون أي تخمين، محتاج منك الأرقام دي الأول:\n\n"
            f"{bullet_list}\n\n"
            "ابعتلي الأرقام دي (حتى لو تقريبية مبدئيًا) أو ارفع ملف المبيعات (`CSV/Excel`) وهطلعلك "
            "التوزيع الأمثل فورًا."
        )

    bullet_list = "\n".join(f"- **{lbl}**" for lbl in labels)
    return (
        "To run the deterministic financial model and Operations Research (OR) optimizer without "
        "guessing any numbers, I need a few core metrics first:\n\n"
        f"{bullet_list}\n\n"
        "Share these numbers (or upload your sales `CSV/Excel` file) and I will compute your "
        "mathematically optimal plan right away."
    )


def render_grounded_or_summary(
    *,
    locale: Locale,
    profile: BusinessProfileSnapshot,
    financial_result: FinancialComputeResult | None,
    or_result: OptimizationResult,
    playbooks: list[Playbook],
) -> str:
    """Deterministic grounded bilingual explanation using ONLY verified numbers.

    Used by the local offline gateway and as a guaranteed-safe fallback if an LLM
    repeatedly fails numeric verification in `trust_gate`.
    """
    cur = or_result.currency.value
    lines: list[str] = []

    if locale == Locale.AR:
        lines.append("### ملخص القرار الأمثل (محرّك بحوث العمليات — OR)")
        if (
            or_result.status == OptimizationStatus.INFEASIBLE_RELAXED
            and or_result.relaxation_report is not None
        ):
            lines.append(f"> **تنبيه قيود:** {or_result.relaxation_report.reason.ar}")
            for rel in or_result.relaxation_report.relaxations:
                lines.append(f"- {rel.explanation.ar}")
            lines.append("")

        if financial_result is not None:
            lines.append(
                f"- **صافي هامش الطلب:** {financial_result.net_margin_per_order:,.2f} {cur} "
                f"| **نقطة تعادل تكلفة الاستحواذ (Break-even CPA):** "
                f"{financial_result.breakeven_cpa:,.2f} {cur}"
            )

        lines.append(
            f"- **صافي الربح الشهري الحالي:** {or_result.baseline_objective:,.2f} {cur} "
            f"← **صافي الربح الأمثل:** {or_result.optimal_objective:,.2f} {cur} "
            f"(تحسّن **+{or_result.objective_uplift:,.2f} {cur}** / "
            f"**{or_result.objective_uplift_pct:.2f}%**)"
        )

        if or_result.allocations:
            lines.append("\n**التوزيع الأمثل للميزانية على القنوات:**")
            for alloc in or_result.allocations:
                sign = "+" if alloc.delta_spend >= 0 else ""
                lines.append(
                    f"- `{alloc.channel_id}`: من {alloc.current_spend:,.2f} {cur} إلى "
                    f"**{alloc.optimal_spend:,.2f} {cur}** ({sign}{alloc.delta_spend:,.2f} {cur}) "
                    f"— طلبات متوقعة: {alloc.expected_orders_optimal:,.2f}"
                )

        binding_sps = [sp for sp in or_result.shadow_prices if sp.is_binding]
        if binding_sps:
            top_sp = max(binding_sps, key=lambda s: s.dual_value)
            lines.append(
                f"\n**القيد الخانق (Shadow Price):** `{top_sp.constraint_name}` — "
                f"{top_sp.unit_description.ar}: **{top_sp.dual_value:,.2f} {cur}**."
            )

        lines.append("\n**خطة التنفيذ (3 خطوات):**")
        if playbooks and Locale.AR in playbooks[0].locales:
            pb_ar = playbooks[0].locales[Locale.AR]
            for idx, step in enumerate(pb_ar.steps, start=1):
                lines.append(f"{idx}. {step}")
        else:
            lines.append("1. أعد توزيع ميزانية القنوات وفق الجدول الأمثل أعلاه فورًا.")
            lines.append("2. راقب القيد الخانق ووسّع طاقته قبل رفع الميزانية الإعلانية الكلية.")
            lines.append("3. سجّل النتائج الفعلية في متابعة الأسبوع القادم لإعادة معايرة المنحنيات.")
        return "\n".join(lines)

    # English rendering
    lines.append("### Optimal Decision Summary (Operations Research Engine)")
    if (
        or_result.status == OptimizationStatus.INFEASIBLE_RELAXED
        and or_result.relaxation_report is not None
    ):
        lines.append(f"> **Constraint Alert:** {or_result.relaxation_report.reason.en}")
        for rel in or_result.relaxation_report.relaxations:
            lines.append(f"- {rel.explanation.en}")
        lines.append("")

    if financial_result is not None:
        lines.append(
            f"- **Net Margin / Order:** {financial_result.net_margin_per_order:,.2f} {cur} "
            f"| **Break-even CPA:** {financial_result.breakeven_cpa:,.2f} {cur}"
        )

    lines.append(
        f"- **Current Monthly Net Profit:** {or_result.baseline_objective:,.2f} {cur} "
        f"-> **Optimal Net Profit:** {or_result.optimal_objective:,.2f} {cur} "
        f"(Uplift: **+{or_result.objective_uplift:,.2f} {cur}** / "
        f"**{or_result.objective_uplift_pct:.2f}%**)"
    )

    if or_result.allocations:
        lines.append("\n**Optimal Channel Budget Allocation:**")
        for alloc in or_result.allocations:
            sign = "+" if alloc.delta_spend >= 0 else ""
            lines.append(
                f"- `{alloc.channel_id}`: {alloc.current_spend:,.2f} {cur} -> "
                f"**{alloc.optimal_spend:,.2f} {cur}** ({sign}{alloc.delta_spend:,.2f} {cur}) "
                f"— expected orders: {alloc.expected_orders_optimal:,.2f}"
            )

    binding_sps = [sp for sp in or_result.shadow_prices if sp.is_binding]
    if binding_sps:
        top_sp = max(binding_sps, key=lambda s: s.dual_value)
        lines.append(
            f"\n**Binding Bottleneck (Shadow Price):** `{top_sp.constraint_name}` — "
            f"{top_sp.unit_description.en}: **{top_sp.dual_value:,.2f} {cur}**."
        )

    lines.append("\n**3-Step Action Plan:**")
    if playbooks and Locale.EN in playbooks[0].locales:
        pb_en = playbooks[0].locales[Locale.EN]
        for idx, step in enumerate(pb_en.steps, start=1):
            lines.append(f"{idx}. {step}")
    else:
        lines.append("1. Reallocate channel budgets according to the optimal split above.")
        lines.append("2. Address the binding bottleneck before scaling total ad budget.")
        lines.append(
            "3. Log actual weekly metrics in your next check-in to recalibrate response curves."
        )

    return "\n".join(lines)
