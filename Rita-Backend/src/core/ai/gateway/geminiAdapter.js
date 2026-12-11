export const createGeminiAdapter = ({
  apiKey,
  model = "gemini-2.0-flash",
  baseUrl = "https://generativelanguage.googleapis.com/v1beta",
  timeoutMs = 30000,
  fetchFn = globalThis.fetch,
}) => {
  const generate = async ({
    systemPrompt,
    messages,
    maxTokens = 1200,
    temperature = 0.2,
    signal,
  }) => {
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is required when LLM_PROVIDER=gemini");
    }

    const startedAt = Date.now();
    const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetchFn(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: messages.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
        generationConfig: {
          temperature,
          maxOutputTokens: maxTokens,
        },
      }),
      signal: signal || AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`Gemini API error ${res.status}: ${body.slice(0, 200)}`);
    }

    const json = await res.json();
    const parts = json.candidates?.[0]?.content?.parts || [];
    const text = parts.map((p) => p.text || "").join("");

    return {
      text,
      usage: {
        model,
        inputTokens: json.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: json.usageMetadata?.candidatesTokenCount ?? 0,
        costUsd: "0.0000",
        latencyMs: Date.now() - startedAt,
      },
    };
  };

  return { provider: "gemini", generate };
};

export default createGeminiAdapter;
