import { createOpenAiAdapter } from "./openaiAdapter.js";
import { createAnthropicAdapter } from "./anthropicAdapter.js";
import { createGeminiAdapter } from "./geminiAdapter.js";
import { createMockLlmAdapter } from "./mockAdapter.js";

export const createLlmGateway = ({
  provider = "mock",
  model,
  openaiApiKey = "",
  anthropicApiKey = "",
  geminiApiKey = "",
  groqApiKey = "",
  timeoutMs = 30000,
  fetchFn = globalThis.fetch,
  customMockGenerator = null,
} = {}) => {
  switch (provider) {
    case "groq":
      return createOpenAiAdapter({
        apiKey: groqApiKey,
        model: model || "openai/gpt-oss-120b",
        baseUrl: "https://api.groq.com/openai/v1",
        providerName: "groq",
        timeoutMs,
        fetchFn,
      });
    case "openai":
      return createOpenAiAdapter({
        apiKey: openaiApiKey,
        model: model || "gpt-4o-mini",
        timeoutMs,
        fetchFn,
      });
    case "anthropic":
      return createAnthropicAdapter({
        apiKey: anthropicApiKey,
        model: model || "claude-3-5-sonnet-latest",
        timeoutMs,
        fetchFn,
      });
    case "gemini":
      return createGeminiAdapter({
        apiKey: geminiApiKey,
        model: model || "gemini-2.0-flash",
        timeoutMs,
        fetchFn,
      });
    case "mock":
    default:
      return createMockLlmAdapter({
        model: model || "mock-rita-v1",
        customGenerator: customMockGenerator,
      });
  }
};

export default createLlmGateway;
