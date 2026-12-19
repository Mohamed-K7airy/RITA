const RETRYABLE_STATUS_CODES = new Set([429, 502, 503, 504]);

const parseRetryAfterMs = (headerVal) => {
  if (!headerVal) return null;
  const seconds = Number(headerVal);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.ceil(seconds * 1000);
  }
  const dateMs = Date.parse(headerVal);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return null;
};

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason || new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason || new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });

export const createOpenAiAdapter = ({
  apiKey,
  model = "gpt-4o-mini",
  baseUrl = "https://api.openai.com/v1",
  providerName = "openai",
  timeoutMs = 30000,
  maxRetries = 3,
  baseBackoffMs = 1000,
  maxBackoffMs = 10000,
  fetchFn = globalThis.fetch,
}) => {
  const generate = async ({
    systemPrompt,
    messages,
    maxTokens = 1600,
    temperature = 0.2,
    signal,
  }) => {
    if (!apiKey) {
      throw new Error(`API key is required when LLM_PROVIDER=${providerName}`);
    }

    const startedAt = Date.now();
    const label = providerName.toUpperCase();
    const isOssReasoningModel = /gpt-oss/i.test(model);
    let currentMaxTokens = isOssReasoningModel ? Math.min(Math.max(maxTokens, 1600), 1800) : maxTokens;
    let emptyRetried = false;

    const executeRequest = async (tokenBudget, msgs = messages) => {
      const reqBody = {
        model,
        temperature,
        max_tokens: tokenBudget,
        messages: [
          { role: "system", content: systemPrompt },
          ...msgs.map((m) => ({ role: m.role, content: m.content })),
        ],
      };
      if (isOssReasoningModel) {
        reqBody.reasoning_effort = "low";
      }
      const payload = JSON.stringify(reqBody);

      let res = null;
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        res = await fetchFn(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: payload,
          signal: signal || AbortSignal.timeout(timeoutMs),
        });

        if (res.ok) break;

        const isRetryable = RETRYABLE_STATUS_CODES.has(res.status);
        if (isRetryable && attempt < maxRetries) {
          const retryAfterMs = parseRetryAfterMs(res.headers?.get?.("retry-after"));
          const expDelay = Math.min(maxBackoffMs, baseBackoffMs * 2 ** attempt);
          const jitter = Math.floor(Math.random() * 250);
          const waitMs = Math.min(
            maxBackoffMs,
            retryAfterMs !== null ? Math.max(retryAfterMs, 250) : expDelay + jitter,
          );
          await res.text().catch(() => "");
          await sleep(waitMs, signal);
          continue;
        }

        const body = await res.text().catch(() => "");
        const err = new Error(`${label} API error ${res.status}: ${body.slice(0, 200)}`);
        err.statusCode = res.status === 429 ? 429 : res.status === 413 ? 413 : 502;
        err.isOperational = true;
        err.retryable = isRetryable;
        throw err;
      }

      return res.json();
    };

    let json;
    try {
      json = await executeRequest(currentMaxTokens);
    } catch (err) {
      // On 413 (TPM request too large, e.g. Groq 8,000 TPM cap), compact history & max_tokens once
      if (err?.statusCode === 413) {
        const compacted = messages.length > 2 ? messages.slice(-2) : messages;
        const shrunk = Math.min(currentMaxTokens, 1024);
        json = await executeRequest(shrunk, compacted);
        currentMaxTokens = shrunk;
      } else {
        throw err;
      }
    }
    let text = String(json.choices?.[0]?.message?.content || "").trim();
    let inputTokens = json.usage?.prompt_tokens ?? 0;
    let outputTokens = json.usage?.completion_tokens ?? 0;

    if (!text && !emptyRetried) {
      emptyRetried = true;
      currentMaxTokens = Math.min(Math.max(currentMaxTokens + 600, 2000), 2400);
      json = await executeRequest(currentMaxTokens);
      text = String(json.choices?.[0]?.message?.content || "").trim();
      inputTokens += json.usage?.prompt_tokens ?? 0;
      outputTokens += json.usage?.completion_tokens ?? 0;
    }

    if (!text) {
      const err = new Error(
        `${label} returned an empty response (finish_reason=${json.choices?.[0]?.finish_reason || "unknown"})`,
      );
      err.statusCode = 502;
      err.isOperational = true;
      err.retryable = true;
      throw err;
    }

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

  return { provider: providerName, generate };
};

export default createOpenAiAdapter;
