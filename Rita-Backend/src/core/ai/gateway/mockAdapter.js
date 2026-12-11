export const createMockLlmAdapter = ({
  model = "mock-rita-v1",
  customGenerator = null,
} = {}) => {
  const generate = async ({
    systemPrompt,
    messages,
    locale = "en",
    registryEntries = [],
  }) => {
    const startedAt = Date.now();

    if (typeof customGenerator === "function") {
      const custom = await customGenerator({
        systemPrompt,
        messages,
        locale,
        registryEntries,
      });
      return {
        text: custom.text ?? "",
        structuredRecommendation: custom.structuredRecommendation ?? null,
        usage: {
          model,
          inputTokens: 120,
          outputTokens: 80,
          costUsd: "0.0000",
          latencyMs: Date.now() - startedAt,
        },
      };
    }

    const firstFact = registryEntries.find((e) => e.factId || e.computationId);
    let text;

    if (locale === "ar") {
      text = firstFact
        ? `بناءً على بيانات مشروعك الموثقة، قيمة ${firstFact.key} الحالية هي [[n:${firstFact.bindingId}]]. الخطوة 1: مراجعة هامش المساهمة لكل منتج قبل زيادة الإنفاق الإعلاني.`
        : "مرحبًا بك في ريتا. يرجى تزويد الأرقام الأساسية لمتجرك (متوسط قيمة الطلب، التكلفة، ونسبة المرتجعات) لنبدأ التحليل الموثق.";
    } else {
      text = firstFact
        ? `Based on your verified business profile, your current ${firstFact.key} is [[n:${firstFact.bindingId}]]. Step 1: Review unit contribution margin before scaling ad spend.`
        : "Welcome to Rita. Please share your core business facts (AOV, unit cost, and return rate) so we can run a verified analysis.";
    }

    return {
      text,
      structuredRecommendation: null,
      usage: {
        model,
        inputTokens: Math.ceil(String(systemPrompt || "").length / 4),
        outputTokens: Math.ceil(text.length / 4),
        costUsd: "0.0000",
        latencyMs: Date.now() - startedAt,
      },
    };
  };

  return { provider: "mock", generate };
};

export default createMockLlmAdapter;
