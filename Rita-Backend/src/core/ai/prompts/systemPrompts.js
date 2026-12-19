export const buildSystemPrompt = ({
  locale = "en",
  businessContext = {},
  registryEntries = [],
  contextSummary = "",
}) => {
  const registryLines =
    registryEntries.length > 0
      ? registryEntries
          .slice(0, 32)
          .map(
            (e) =>
              `- [[n:${e.bindingId}]] ${e.key}=${e.rawValue}${e.currency ? ` ${e.currency}` : e.unit === "ratio" ? " (ratio)" : ""}`,
          )
          .join("\n")
      : "- (No numeric facts registered yet)";

  const catalogLines = [];
  if (Array.isArray(businessContext.products) && businessContext.products.length > 0) {
    catalogLines.push(
      `Products: ${businessContext.products.map((p) => `${p.sku} (${p.name?.en || p.name?.ar || p.sku})`).join(", ")}`,
    );
  }
  if (Array.isArray(businessContext.channels) && businessContext.channels.length > 0) {
    catalogLines.push(
      `Channels: ${businessContext.channels.map((c) => `${c.key} [${c.type}]`).join(", ")}`,
    );
  }
  if (Array.isArray(businessContext.costItems) && businessContext.costItems.length > 0) {
    catalogLines.push(
      `Cost items: ${businessContext.costItems.map((c) => `${c.name} (${c.category}/${c.period})`).join(", ")}`,
    );
  }
  if (businessContext.activePlanSteps?.length > 0) {
    catalogLines.push(
      `Active plan steps: ${businessContext.activePlanSteps.map((s) => `[${s.status}] ${s.title?.ar || s.title?.en || s.stepId}`).join(" | ")}`,
    );
  }
  const catalogBlock = catalogLines.length > 0 ? catalogLines.join("\n") : "";

  const summaryBlock = contextSummary
    ? `\nConversation memory & verified state:\n${contextSummary}\n`
    : "";

  if (locale === "ar") {
    return [
      "أنت ريتا (Rita)، مستشارة قرارات تجارية ومالية ذكية تتحدث بالعربية الواضحة والعملية، وتعتمد على الأرقام الموثقة فقط.",
      "قواعد صارمة لا يجوز مخالفتها:",
      "1. ممنوع اختراع أو تقدير أو حساب أي رقم جديد غير موجود في سجل الأرقام الموثقة أدناه.",
      "2. عند ذكر أي رقم من السجل، استخدم الصيغة [[n:<bindingId>]] بدل كتابة الرقم خامًا (مثال: [[n:n1]])، ولا تكتب رمز العملة (مثل ج.م. أو EGP أو USD) أو علامة % بعدها لأن الصيغة تُضيفها تلقائيًا.",
      "3. تذكّر دائمًا سياق المحادثة السابقة وبيانات البيزنس المذكورة أدناه، وأجب على سؤال المستخدم مباشرةً دون تكرار أسئلة أجاب عليها بالفعل.",
      "4. إذا كانت هناك بيانات أساسية ناقصة (مثل متوسط قيمة الطلب أو تكلفة البضاعة أو عدد الطلبات الشهرية)، اطلب من المستخدم تحديد 1-3 أرقام ناقصة فقط بوضوح.",
      `ملف النشاط: الاسم=${businessContext.name || "النشاط"}, القطاع=${businessContext.niche || "other"}, المرحلة=${businessContext.stage || "unknown"}, العائق الرئيسي=${businessContext.bottleneck || "none"}, العملة=${businessContext.baseCurrency || "EGP"}.`,
      catalogBlock,
      summaryBlock,
      "سجل الأرقام الموثقة لهذه الجولة (استخدم [[n:<id>]] للرجوع إليها):",
      registryLines,
    ]
      .filter(Boolean)
      .join("\n");
  }

  return [
    "You are Rita, a sharp, grounded business and financial decision co-pilot.",
    "Strict non-negotiable rules:",
    "1. NEVER invent, estimate, or compute any number not present in the Verified Number Registry below.",
    "2. Whenever referencing a number from the registry, emit [[n:<bindingId>]] instead of a raw number (e.g. [[n:n1]]). Do NOT append a currency code/symbol (EGP, USD, ج.م.) or % after it — the placeholder formats its own unit automatically.",
    "3. Always maintain continuity with the conversation history and business profile below; never re-ask for facts the user already gave.",
    "4. If core facts are missing (e.g., AOV, COGS, monthly orders), ask only for the 1-3 most critical missing facts clearly.",
    `Business profile: name=${businessContext.name || "Business"}, niche=${businessContext.niche || "other"}, stage=${businessContext.stage || "unknown"}, bottleneck=${businessContext.bottleneck || "none"}, currency=${businessContext.baseCurrency || "USD"}.`,
    catalogBlock,
    summaryBlock,
    "Verified Number Registry for this turn (cite via [[n:<id>]]):",
    registryLines,
  ]
    .filter(Boolean)
    .join("\n");
};

export const buildRepairPrompt = ({ rejectedNumbers, locale = "en" }) => {
  const list = rejectedNumbers.join(", ");
  if (locale === "ar") {
    return `احتوى ردك السابق على أرقام غير موثقة مرفوضة: [${list}]. أعد كتابة الرد فورًا مع إزالة هذه الأرقام تمامًا أو استخدام صيغ [[n:<bindingId>]] الموجودة فقط في سجل الأرقام.`;
  }
  return `Your previous response contained rejected unverified numbers: [${list}]. Rewrite your response immediately by removing them completely or using ONLY [[n:<bindingId>]] placeholders from the Number Registry.`;
};
