export const createOpenAiAdapter = ({
  apiKey,
  model = "gpt-4o-mini",
  baseUrl = "https://api.openai.com/v1",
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
      throw new Error("OPENAI_API_KEY is required when LLM_PROVIDER=openai");
    }

    const startedAt = Date.now();
    const res = await fetchFn(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature,
        max_tokens: maxTokens,
        messages: [
          { role: "system", content: systemPrompt },
          ...messages.map((m) => ({ role: m.role, content: m.content })),
        ],
      }),
      signal: signal || AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`OpenAI API error ${res.status}: ${body.slice(0, 200)}`);
    }

    const json = await res.json();
    const text = json.choices?.[0]?.message?.content || "";
    const inputTokens = json.usage?.prompt_tokens ?? 0;
    const outputTokens = json.usage?.completion_tokens ?? 0;

    return {
      text,
      usage: {
        model: json.model || model,
        inputTokens,
        outputTokens,
        costUsd: "0.0000",
        latencyMs: Date.now() - startedAt,
      },
    };
  };

  return { provider: "openai", generate };
};

export default createOpenAiAdapter;
