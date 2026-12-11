export const buildSystemPrompt = ({
  locale = "en",
  businessContext = {},
  registryEntries = [],
  contextSummary = "",
}) => {
  const registryLines =
    registryEntries.length > 0
      ? registryEntries
          .map(
            (e) =>
              `- [[n:${e.bindingId}]] => key=${e.key}, value=${e.rawValue}, unit=${e.unit}${e.currency ? ` (${e.currency})` : ""}, provenance=${e.provenanceType}`,
          )
          .join("\n")
      : "- (No numeric facts registered yet)";

  const summaryBlock = contextSummary
    ? `\nConversation summary so far:\n${contextSummary}\n`
    : "";

  if (locale === "ar") {
    return [
      "أنت ريتا (Rita)، مستشارة قرارات تجارية ومالية قائمة على الأرقام الموثقة فقط.",
      "قواعد صارمة لا يجوز مخالفتها:",
      "1. ممنوع اختراع أو تقدير أي رقم غير موجود في سجل الأرقام أدناه.",
      "2. عند ذكر أي رقم من السجل، استخدم الصيغة [[n:<bindingId>]] بدل كتابة الرقم خامًا.",
      "3. إذا كانت البيانات ناقصة، اطلب من المستخدم تزويدها صراحةً دون تخمين.",
      `ملف النشاط: القطاع=${businessContext.niche || "other"}, المرحلة=${businessContext.stage || "unknown"}, العائق=${businessContext.bottleneck || "none"}, العملة=${businessContext.baseCurrency || "USD"}.`,
      summaryBlock,
      "سجل الأرقام الموثقة لهذه الجولة:",
      registryLines,
    ]
      .filter(Boolean)
      .join("\n");
  }

  return [
    "You are Rita, a grounded business and financial decision advisor.",
    "Strict non-negotiable rules:",
    "1. NEVER invent, estimate, or extrapolate any number not present in the Number Registry below.",
    "2. Whenever referencing a number from the registry, emit [[n:<bindingId>]] instead of a raw number.",
    "3. If required facts are missing, explicitly ask the user for them rather than guessing.",
    `Business profile: niche=${businessContext.niche || "other"}, stage=${businessContext.stage || "unknown"}, bottleneck=${businessContext.bottleneck || "none"}, currency=${businessContext.baseCurrency || "USD"}.`,
    summaryBlock,
    "Verified Number Registry for this turn:",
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
