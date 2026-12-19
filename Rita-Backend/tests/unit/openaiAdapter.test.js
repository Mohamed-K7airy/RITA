import { describe, expect, it, vi } from "vitest";
import { createOpenAiAdapter } from "../../src/core/ai/gateway/openaiAdapter.js";

const makeResponse = (status, body, headers = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: {
    get: (k) => headers[k.toLowerCase()] ?? null,
  },
  text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  json: async () => body,
});

describe("createOpenAiAdapter retry & error handling", () => {
  it("retries on 429 and succeeds on a subsequent attempt", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        makeResponse(429, { error: { message: "rate limited" } }, { "retry-after": "0" }),
      )
      .mockResolvedValueOnce(
        makeResponse(200, {
          model: "openai/gpt-oss-120b",
          choices: [{ message: { content: "ok-after-retry" } }],
          usage: { prompt_tokens: 10, completion_tokens: 4 },
        }),
      );

    const adapter = createOpenAiAdapter({
      apiKey: "test-key",
      providerName: "groq",
      baseUrl: "https://api.groq.com/openai/v1",
      model: "openai/gpt-oss-120b",
      maxRetries: 2,
      baseBackoffMs: 10,
      maxBackoffMs: 50,
      fetchFn,
    });

    const result = await adapter.generate({
      systemPrompt: "sys",
      messages: [{ role: "user", content: "hi" }],
    });

    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(result.text).toBe("ok-after-retry");
    expect(result.usage.model).toBe("openai/gpt-oss-120b");
  });

  it("throws operational 429 error with provider name after exhausting retries", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        makeResponse(429, { error: { message: "rate limited" } }, { "retry-after": "0" }),
      );

    const adapter = createOpenAiAdapter({
      apiKey: "test-key",
      providerName: "groq",
      baseUrl: "https://api.groq.com/openai/v1",
      model: "openai/gpt-oss-120b",
      maxRetries: 1,
      baseBackoffMs: 10,
      maxBackoffMs: 50,
      fetchFn,
    });

    await expect(
      adapter.generate({
        systemPrompt: "sys",
        messages: [{ role: "user", content: "hi" }],
      }),
    ).rejects.toMatchObject({
      message: expect.stringContaining("GROQ API error 429"),
      statusCode: 429,
      isOperational: true,
      retryable: true,
    });

    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("does not retry on non-retryable 400 errors", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(makeResponse(400, { error: { message: "bad request" } }));

    const adapter = createOpenAiAdapter({
      apiKey: "test-key",
      providerName: "groq",
      maxRetries: 3,
      baseBackoffMs: 10,
      fetchFn,
    });

    await expect(
      adapter.generate({
        systemPrompt: "sys",
        messages: [{ role: "user", content: "hi" }],
      }),
    ).rejects.toMatchObject({
      message: expect.stringContaining("GROQ API error 400"),
      statusCode: 502,
      retryable: false,
    });

    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
