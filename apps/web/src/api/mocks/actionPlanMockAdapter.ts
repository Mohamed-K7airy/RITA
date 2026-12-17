import type { ThreeStepPlan } from "@/api/contracts";

const PLAN_STORAGE_KEY = "rita.action_plan.v1";

/**
 * Isolated mock adapter for GET / PATCH /api/v1/businesses/{id}/plan (S1-07).
 * Provides exactly three prioritized bilingual actions aligned with Rita Playbooks (§8.2).
 */
export const INITIAL_MOCK_ACTION_PLAN: ThreeStepPlan = {
  business_id: "biz_77a1",
  playbook_id: "cod-whatsapp-confirmation",
  updated_at: "2026-12-15T18:30:00.000Z",
  steps: [
    {
      step_id: "act_01",
      order: 1,
      playbook_id: "cod-whatsapp-confirmation",
      status: "in_progress",
      priority: "critical",
      effort: "low",
      estimated_duration: { en: "2–3 days", ar: "2–3 أيام" },
      provenance_type: "sourced",
      title: {
        en: "Tiered WhatsApp COD Order Confirmation",
        ar: "تأكيد طلبات الدفع عند الاستلام عبر واتساب بنظام الشرائح",
      },
      description: {
        en: "Confirm high-AOV Cash-on-Delivery orders within 15 minutes via structured WhatsApp templates before courier handoff.",
        ar: "تأكيد طلبات الدفع عند الاستلام عالية القيمة خلال 15 دقيقة عبر قوالب واتساب مهيكلة قبل التسليم لشركة الشحن.",
      },
      expected_impact: {
        en: "High · Protects unit margin & cuts failed delivery losses",
        ar: "مرتفع · يحمي هامش الطلب ويخفض خسائر المرتجعات",
      },
      problem_addressed: {
        en: "22.0% COD return rate erodes shipping costs and ties up inventory on unverified orders.",
        ar: "نسبة مرتجعات الدفع عند الاستلام البالغة 22.0% تستنزف تكاليف الشحن وتجمّد المخزون في طلبات غير مؤكدة.",
      },
      recommended_action: {
        en: "Segment orders above average order value ($46.50) into a 15-minute WhatsApp confirmation queue with delivery window selection.",
        ar: "فصل الطلبات الأعلى من متوسط قيمة الطلب ($46.50) في مسار تأكيد سريع عبر واتساب خلال 15 دقيقة مع تحديد موعد التسليم.",
      },
      reasoning: {
        en: "Field-tested Playbook data shows unconfirmed high-ticket COD shipments account for the majority of courier rejections.",
        ar: "تُظهر بيانات الـ Playbooks المجرّبة أن شحنات COD غير المؤكدة عالية القيمة تمثل النسبة الأكبر من المرتجعات.",
      },
      expected_outcome: {
        en: "Reduce COD return rate toward <15% within 30–60 days while improving courier settlement speed.",
        ar: "خفض نسبة مرتجعات COD إلى أقل من 15% خلال 30–60 يومًا مع تسريع تحصيل المبالغ من شركة الشحن.",
      },
      required_resources: [
        {
          en: "1 customer support agent (2 hrs/day) for high-AOV confirmations",
          ar: "موظف خدمة عملاء واحد (ساعتان يوميًا) لتأكيد الطلبات الأعلى قيمة",
        },
        {
          en: "Structured Arabic/English WhatsApp confirmation templates",
          ar: "قوالب رسائل تأكيد مهيكلة باللغتين العربية والإنجليزية على واتساب",
        },
      ],
      success_metrics: [
        {
          term_id: "cod",
          label: { en: "COD Return Rate", ar: "نسبة مرتجعات COD" },
          target: { en: "< 15.0%", ar: "أقل من 15.0%" },
        },
        {
          term_id: "net_profit",
          label: { en: "Net Margin / Order", ar: "صافي الهامش لكل طلب" },
          target: { en: "Maintain >= $14.20", ar: "الحفاظ على >= $14.20" },
        },
      ],
      implementation_steps: [
        {
          id: "s1_1",
          text: {
            en: "Tag incoming COD orders above $46.50 in your order sheet.",
            ar: "وسم طلبات الدفع عند الاستلام الأعلى من $46.50 في جدول الطلبات.",
          },
          done: true,
        },
        {
          id: "s1_2",
          text: {
            en: "Send structured WhatsApp confirmation + delivery-window message within 15 minutes.",
            ar: "إرسال رسالة تأكيد مهيكلة بموعد التسليم عبر واتساب خلال 15 دقيقة.",
          },
          done: false,
        },
        {
          id: "s1_3",
          text: {
            en: "Track confirmed-to-delivered ratio separately by ad campaign.",
            ar: "قياس نسبة التسليم الفعلي لكل حملة إعلانية على حدة أسبوعيًا.",
          },
          done: false,
        },
      ],
      owner_note: "",
      updated_at: "2026-12-15T18:30:00.000Z",
    },
    {
      step_id: "act_02",
      order: 2,
      playbook_id: "or-budget-reallocation",
      status: "not_started",
      priority: "high",
      effort: "medium",
      estimated_duration: { en: "1 week", ar: "أسبوع واحد" },
      provenance_type: "optimized",
      title: {
        en: "Reallocate Weekly Ad Spend to OR-Optimal Channel Split",
        ar: "إعادة توزيع ميزانية الإعلانات وفق الحل الأمثل لمحرك الـ OR",
      },
      description: {
        en: "Shift $550 from saturated cold Meta acquisition into high-intent Retargeting and WhatsApp repeat buyer reactivation.",
        ar: "نقل $550 من إعلانات الاستحواذ المتشبعة إلى إعادة الاستهداف وتنشيط العملاء السابقين عبر واتساب.",
      },
      expected_impact: {
        en: "High · +19.4% projected net profit uplift under 400 orders/wk cap",
        ar: "مرتفع · +19.4% زيادة متوقعة في صافي الربح ضمن سقف 400 طلب/أسبوع",
      },
      problem_addressed: {
        en: "Cold acquisition campaigns hit diminishing returns while high-margin repeat channels remain underfunded.",
        ar: "حملات الاستحواذ البارد وصلت لمرحلة تناقص العائد بينما قنوات إعادة الشراء عالية الهامش لا تحصل على ميزانية كافية.",
      },
      recommended_action: {
        en: "Apply the BudgetAllocationModel split: Meta Acquisition $950, Retargeting $1,150, WhatsApp Reactivation $900.",
        ar: "تطبيق التوزيع الأمثل من نموذج BudgetAllocationModel: استحواذ Meta ($950)، إعادة الاستهداف ($1,150)، تنشيط واتساب ($900).",
      },
      reasoning: {
        en: "Deterministic convex optimization confirms higher incremental contribution margin per dollar on warm audiences without breaching fulfilment capacity.",
        ar: "أثبت التحسين الرياضي الحتمي أن العائد الحدي لكل دولار أعلى في الجمهور الدافئ دون تجاوز سقف الطاقة التشغيلية.",
      },
      expected_outcome: {
        en: "Lower blended CAC and higher ROAS while keeping weekly order volume inside operational capacity.",
        ar: "خفض متوسط تكلفة الاكتساب (CAC) ورفع العائد الإعلاني (ROAS) مع الحفاظ على استقرار التجهيز الأسبوعي.",
      },
      required_resources: [
        {
          en: "Ad account access (Meta Ads Manager) + segmented repeat-buyer list",
          ar: "صلاحية مدير إعلانات Meta + قائمة شرائح العملاء السابقين",
        },
        {
          en: "2 refreshed retargeting creatives highlighting bundle value",
          ar: "تصميمان جديدان لإعادة الاستهداف يبرزان قيمة الباقات",
        },
      ],
      success_metrics: [
        {
          term_id: "roas",
          label: { en: "Blended ROAS", ar: "العائد على الإنفاق الإعلاني (ROAS)" },
          target: { en: ">= 3.4x", ar: ">= 3.4x" },
        },
        {
          term_id: "cac",
          label: { en: "Blended CAC", ar: "تكلفة اكتساب العميل (CAC)" },
          target: { en: "<= $8.50", ar: "<= $8.50" },
        },
      ],
      implementation_steps: [
        {
          id: "s2_1",
          text: {
            en: "Reduce cold Meta ad-set daily cap and move $550 to 30-day retargeting.",
            ar: "خفض السقف اليومي لحملات الاستحواذ البارد وتحويل $550 لإعادة استهداف آخر 30 يومًا.",
          },
          done: false,
        },
        {
          id: "s2_2",
          text: {
            en: "Launch a segmented WhatsApp repeat-order campaign for 45–90 day past buyers.",
            ar: "إطلاق حملة واتساب مخصصة للعملاء الذين اشتروا خلال آخر 45–90 يومًا.",
          },
          done: false,
        },
        {
          id: "s2_3",
          text: {
            en: "Review 7-day actual vs. expected performance in next weekly check-in.",
            ar: "مراجعة الأداء الفعلي مقابل المتوقع بعد 7 أيام في المتابعة الأسبوعية.",
          },
          done: false,
        },
      ],
      owner_note: "",
      updated_at: "2026-12-15T18:30:00.000Z",
    },
    {
      step_id: "act_03",
      order: 3,
      playbook_id: "fulfilment-bottleneck-relief",
      status: "not_started",
      priority: "medium",
      effort: "high",
      estimated_duration: { en: "2 weeks", ar: "أسبوعان" },
      provenance_type: "computed",
      title: {
        en: "Expand Weekly Fulfilment Capacity & Introduce AOV Bundles",
        ar: "توسيع طاقة التجهيز الأسبوعية وإطلاق باقات لرفع متوسط الطلب",
      },
      description: {
        en: "Relieve the binding 400 orders/week fulfilment bottleneck and lift AOV through curated 2-item bundles.",
        ar: "تخفيف القيد الخانق لطاقة التجهيز (400 طلب/أسبوع) ورفع متوسط قيمة الطلب عبر باقات مجمّعة.",
      },
      expected_impact: {
        en: "Medium–High · Unlocks shadow-price profit ceiling for scaling",
        ar: "متوسط إلى مرتفع · يفتح سقف الربح المقيّد بسعر الظل للتوسع",
      },
      problem_addressed: {
        en: "Shadow price analysis flags weekly fulfilment capacity as the active bottleneck limiting profitable ad scale.",
        ar: "تحليل سعر الظل يوضح أن طاقة التجهيز الأسبوعية هي القيد النشط الذي يمنع التوسع المربح في الإعلانات.",
      },
      recommended_action: {
        en: "Pre-pack top 3 SKUs into ready-to-ship bundles and add part-time packing shifts on peak days.",
        ar: "تجهيز مسبق لأكثر 3 أصناف مبيعًا كباقات جاهزة للشحن مع إضافة وردية تغليف جزئية في أيام الذروة.",
      },
      reasoning: {
        en: "Raising AOV increases revenue per packed parcel while pre-packed bundles raise weekly throughput above 400 orders.",
        ar: "رفع متوسط الطلب يزيد الإيراد لكل طرد مُجهّز، بينما الباقات الجاهزة ترفع الطاقة الأسبوعية فوق 400 طلب.",
      },
      expected_outcome: {
        en: "Higher AOV above $54 and +50 orders/week extra fulfilment headroom.",
        ar: "رفع متوسط قيمة الطلب فوق $54 وإضافة طاقة تجهيز تتجاوز +50 طلبًا أسبوعيًا.",
      },
      required_resources: [
        {
          en: "Packaging supplies for 2-item bundles + 1 part-time packing shift",
          ar: "مستلزمات تغليف للباقات الثنائية + وردية تغليف جزئية في أيام الذروة",
        },
      ],
      success_metrics: [
        {
          term_id: "aov",
          label: { en: "Average Order Value (AOV)", ar: "متوسط قيمة الطلب (AOV)" },
          target: { en: ">= $54.00", ar: ">= $54.00" },
        },
        {
          term_id: "shadow_price",
          label: { en: "Fulfilment Shadow Price", ar: "سعر الظل لطاقة التجهيز" },
          target: { en: "Unlock +50 orders/wk", ar: "رفع الطاقة +50 طلب/أسبوع" },
        },
      ],
      implementation_steps: [
        {
          id: "s3_1",
          text: {
            en: "Select top 2 complementary SKUs with healthy gross margin for a starter bundle.",
            ar: "اختيار أفضل منتجين متكاملين بهامش ربح قوي لتكوين باقة مجمّعة.",
          },
          done: false,
        },
        {
          id: "s3_2",
          text: {
            en: "Pre-pack 100 bundle units ahead of peak weekend campaign traffic.",
            ar: "تغليف 100 باقة مسبقًا قبل ذروة حملات نهاية الأسبوع.",
          },
          done: false,
        },
        {
          id: "s3_3",
          text: {
            en: "Update weekly fulfilment cap in Living Business Profile once validated.",
            ar: "تحديث سقف التجهيز الأسبوعي في ملف البيزنس الحي بعد التحقق العملي.",
          },
          done: false,
        },
      ],
      owner_note: "",
      updated_at: "2026-12-15T18:30:00.000Z",
    },
  ],
};

export function loadMockActionPlan(): ThreeStepPlan {
  if (typeof window === "undefined") return INITIAL_MOCK_ACTION_PLAN;
  try {
    const raw = window.localStorage.getItem(PLAN_STORAGE_KEY);
    if (!raw) return INITIAL_MOCK_ACTION_PLAN;
    const parsed = JSON.parse(raw) as ThreeStepPlan;
    if (parsed && Array.isArray(parsed.steps) && parsed.steps.length === 3) {
      return parsed;
    }
  } catch {
    // Ignore invalid cache
  }
  return INITIAL_MOCK_ACTION_PLAN;
}

export async function saveMockActionPlan(
  plan: ThreeStepPlan,
): Promise<ThreeStepPlan> {
  await new Promise((resolve) => window.setTimeout(resolve, 140));
  const updated: ThreeStepPlan = {
    ...plan,
    updated_at: new Date().toISOString(),
  };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage quota errors
    }
  }
  return updated;
}
