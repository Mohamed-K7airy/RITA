export const createAnthropicAdapter = ({
  apiKey,
  model = "claude-3-5-sonnet-latest",
  baseUrl = "https://api.anthropic.com/v1",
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
      throw new Error(
        "ANTHROPIC_API_KEY is required when LLM_PROVIDER=anthropic",
      );
    }

    const startedAt = Date.now();
    const res = await fetchFn(`${baseUrl}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        system: systemPrompt,
        max_tokens: maxTokens,
        temperature,
        messages: messages.map((m) => ({
          role: m.role === "assistant" ? "assistant" : "user",
          content: m.content,
        })),
      }),
      signal: signal || AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(
        `Anthropic API error ${res.status}: ${body.slice(0, 200)}`,
      );
    }

    const json = await res.json();
    const text = (json.content || [])
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("");

    return {
      text,
      usage: {
        model: json.model || model,
        inputTokens: json.usage?.input_tokens ?? 0,
        outputTokens: json.usage?.output_tokens ?? 0,
        costUsd: "0.0000",
        latencyMs: Date.now() - startedAt,
      },
    };
  };

  return { provider: "anthropic", generate };
};

export default createAnthropicAdapter;
