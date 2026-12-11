import env from "../../config/env.js";
import {
  OR_CONTRACT_VERSION,
  capabilitiesResponseSchema,
  optimizeRequestSchema,
} from "../../core/orBridge/contractSchemas.js";
import { buildSignedHeaders } from "../../core/orBridge/signer.js";

export class OrClientError extends Error {
  constructor(message, { code = "OR_UNAVAILABLE", statusCode = 502, retryable = false } = {}) {
    super(message);
    this.name = "OrClientError";
    this.code = code;
    this.statusCode = statusCode;
    this.retryable = retryable;
  }
}

export const createOrClient = ({
  baseUrl = env.OR_SERVICE_URL,
  serviceToken = env.OR_SERVICE_TOKEN,
  hmacSecret = env.OR_HMAC_SECRET,
  timeoutMs = env.OR_TIMEOUT_MS,
  failureThreshold = 3,
  cooldownMs = 30000,
  fetchFn = globalThis.fetch,
} = {}) => {
  let consecutiveFailures = 0;
  let circuitOpenUntil = 0;

  const ensureConfigured = () => {
    if (!baseUrl) {
      throw new OrClientError("Optimization service URL is not configured", {
        code: "OR_NOT_CONFIGURED",
        statusCode: 503,
      });
    }
    if (!hmacSecret) {
      throw new OrClientError("Optimization service HMAC secret is not configured", {
        code: "OR_NOT_CONFIGURED",
        statusCode: 503,
      });
    }
  };

  const checkCircuit = () => {
    if (circuitOpenUntil > Date.now()) {
      throw new OrClientError(
        "Optimization service temporarily unavailable (circuit open)",
        { code: "OR_CIRCUIT_OPEN", statusCode: 503, retryable: true },
      );
    }
  };

  const recordSuccess = () => {
    consecutiveFailures = 0;
    circuitOpenUntil = 0;
  };

  const recordFailure = () => {
    consecutiveFailures += 1;
    if (consecutiveFailures >= failureThreshold) {
      circuitOpenUntil = Date.now() + cooldownMs;
    }
  };

  const requestWithSingleRetry = async (url, init, reqTimeoutMs) => {
    let lastError = null;
    // Retry at most once on transport errors or HTTP 503 (Architecture §3)
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetchFn(url, {
          ...init,
          signal: AbortSignal.timeout(reqTimeoutMs),
        });

        if (res.status === 503 && attempt === 0) {
          lastError = new OrClientError("OR service returned 503", {
            code: "OR_503",
            statusCode: 503,
            retryable: true,
          });
          continue;
        }

        if (!res.ok) {
          const text = await res.text().catch(() => "");
          if (res.status >= 500) recordFailure();
          throw new OrClientError(
            `OR service responded with HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ""}`,
            {
              code: `OR_HTTP_${res.status}`,
              statusCode: res.status === 503 ? 503 : 502,
              retryable: res.status === 503,
            },
          );
        }

        const json = await res.json();
        recordSuccess();
        return json;
      } catch (err) {
        if (err instanceof OrClientError && !err.retryable) {
          throw err;
        }
        lastError =
          err instanceof OrClientError
            ? err
            : new OrClientError(err?.message || "OR service network error", {
                code: err?.name === "TimeoutError" ? "OR_TIMEOUT" : "OR_NETWORK_ERROR",
                statusCode: 504,
                retryable: true,
              });

        if (attempt === 1) {
          recordFailure();
          throw lastError;
        }
      }
    }
    recordFailure();
    throw lastError;
  };

  const fetchCapabilities = async () => {
    ensureConfigured();
    checkCircuit();
    const url = `${baseUrl.replace(/\/+$/, "")}/v1/capabilities`;
    const headers = serviceToken
      ? { Authorization: `Bearer ${serviceToken}` }
      : {};
    const raw = await requestWithSingleRetry(
      url,
      { method: "GET", headers },
      timeoutMs,
    );
    const parsed = capabilitiesResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw new OrClientError("Invalid OR capabilities contract response", {
        code: "CONTRACT_VIOLATION",
        statusCode: 502,
      });
    }
    return parsed.data;
  };

  const postOptimize = async ({ requestId, model, inputs, options = {} }) => {
    ensureConfigured();
    checkCircuit();

    const payload = {
      contractVersion: OR_CONTRACT_VERSION,
      requestId,
      model,
      inputs,
      options: {
        timeLimitMs: options.timeLimitMs ?? timeoutMs,
        returnShadowPrices: options.returnShadowPrices ?? true,
        relaxIfInfeasible: options.relaxIfInfeasible ?? true,
      },
    };

    const reqCheck = optimizeRequestSchema.safeParse(payload);
    if (!reqCheck.success) {
      throw new OrClientError(
        `Invalid OR request payload: ${reqCheck.error.issues.map((i) => i.message).join("; ")}`,
        { code: "INVALID_OR_REQUEST", statusCode: 400 },
      );
    }

    const rawBody = JSON.stringify(reqCheck.data);
    const headers = buildSignedHeaders({
      rawBody,
      secret: hmacSecret,
      serviceToken,
    });

    const url = `${baseUrl.replace(/\/+$/, "")}/v1/optimize`;
    const reqTimeout = Math.max(
      timeoutMs,
      (reqCheck.data.options?.timeLimitMs ?? timeoutMs) + 1000,
    );
    return requestWithSingleRetry(
      url,
      { method: "POST", headers, body: rawBody },
      reqTimeout,
    );
  };

  return {
    fetchCapabilities,
    postOptimize,
    getCircuitState: () => ({
      consecutiveFailures,
      isOpen: circuitOpenUntil > Date.now(),
    }),
  };
};

export const defaultOrClient = createOrClient();
export default defaultOrClient;
