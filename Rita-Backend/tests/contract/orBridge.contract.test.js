import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  OR_MODELS,
  capabilitiesResponseSchema,
  optimizeRequestSchema,
} from "../../src/core/orBridge/contractSchemas.js";
import { buildOrInputs } from "../../src/core/orBridge/mappers.js";
import { validateOrResponse } from "../../src/core/orBridge/responseValidators.js";
import {
  buildSignedHeaders,
  verifyOrSignature,
} from "../../src/core/orBridge/signer.js";
import { createOrClient } from "../../src/services/integrations/orClient.js";
import { createMockOrServer } from "../../scripts/mockOrService.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = JSON.parse(
  fs.readFileSync(
    path.resolve(__dirname, "../../src/contracts/optimization/v1/fixtures.json"),
    "utf8",
  ),
);

const TEST_SECRET = "contract-test-hmac-secret-32-chars-minimum";
const TEST_TOKEN = "contract-test-service-token";

describe("Phase 5: OR Bridge Contract, HMAC, Constraint Verification & Mock Service Tests", () => {
  let mockServer;
  let baseUrl;

  beforeAll(async () => {
    mockServer = createMockOrServer({
      hmacSecret: TEST_SECRET,
      serviceToken: TEST_TOKEN,
    });
    await new Promise((resolve) => mockServer.listen(0, "127.0.0.1", resolve));
    const { port } = mockServer.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => mockServer.close(resolve));
  });

  it("validates shared v1 fixtures against contract schemas and decimal.js constraints", () => {
    expect(
      capabilitiesResponseSchema.safeParse(FIXTURES.capabilities).success,
    ).toBe(true);

    for (const [model, sample] of Object.entries(FIXTURES.samples)) {
      expect(optimizeRequestSchema.safeParse(sample.request).success).toBe(true);
      const check = validateOrResponse({
        model,
        expectedRequestId: sample.request.requestId,
        inputs: sample.request.inputs,
        rawResponse: sample.response,
      });
      expect(check.ok).toBe(true);
    }
  });

  it("enforces HMAC-SHA256 signature and rejects tampered body or >60s timestamp skew", () => {
    const rawBody = JSON.stringify({ hello: "world" });
    const now = 1_700_000_000_000;
    const headers = buildSignedHeaders({
      rawBody,
      secret: TEST_SECRET,
      serviceToken: TEST_TOKEN,
      nowMs: now,
    });

    expect(
      verifyOrSignature({
        timestamp: headers["X-Timestamp"],
        signature: headers["X-Signature"],
        rawBody,
        secret: TEST_SECRET,
        nowMs: now + 30_000,
      }),
    ).toBe(true);

    // Tampered body -> fails
    expect(
      verifyOrSignature({
        timestamp: headers["X-Timestamp"],
        signature: headers["X-Signature"],
        rawBody: JSON.stringify({ hello: "tampered" }),
        secret: TEST_SECRET,
        nowMs: now,
      }),
    ).toBe(false);

    // Expired timestamp (> 60s skew) -> fails
    expect(
      verifyOrSignature({
        timestamp: headers["X-Timestamp"],
        signature: headers["X-Signature"],
        rawBody,
        secret: TEST_SECRET,
        nowMs: now + 65_000,
      }),
    ).toBe(false);
  });

  it("anonymizes mapped OR inputs (zero PII, tenant IDs, or display names)", () => {
    const mapped = buildOrInputs(OR_MODELS.BUDGET_ALLOCATION, {
      facts: [{ key: "monthly_ad_budget", valueNumber: "10000.00" }],
      channels: [
        {
          _id: "507f1f77bcf86cd799439011",
          organizationId: "507f1f77bcf86cd799439012",
          key: "meta_retargeting",
          label: { en: "Secret Brand Retargeting", ar: "اسم شركة سري" },
          currentSpend: "4000.00",
          minSpend: "1000.00",
          maxSpend: "6000.00",
          responseCurve: {
            segments: [{ upTo: "6000.00", marginalReturn: "3.5" }],
          },
        },
      ],
    });

    const serialized = JSON.stringify(mapped);
    expect(serialized).not.toContain("Secret Brand");
    expect(serialized).not.toContain("507f1f77bcf86cd799439012");
    expect(mapped.channels[0].channelKey).toBe("meta_retargeting");
  });

  it("rejects OR solutions violating budget, min/max spend, or MOQ constraints (CONTRACT_VIOLATION)", () => {
    const sample = FIXTURES.samples.budget_allocation;
    const overBudgetResponse = structuredClone(sample.response);
    overBudgetResponse.solution.allocations[0].recommendedSpend = "6000.00";
    overBudgetResponse.solution.allocations[1].recommendedSpend = "6000.00"; // sum 12000 > 10000

    const checkBudget = validateOrResponse({
      model: OR_MODELS.BUDGET_ALLOCATION,
      expectedRequestId: sample.request.requestId,
      inputs: sample.request.inputs,
      rawResponse: overBudgetResponse,
    });
    expect(checkBudget.ok).toBe(false);
    expect(checkBudget.code).toBe("CONTRACT_VIOLATION");
    expect(checkBudget.violations.join(" ")).toMatch(/exceeds totalBudget/);

    // MOQ violation on inventory_cashflow
    const invSample = FIXTURES.samples.inventory_cashflow;
    const badMoq = structuredClone(invSample.response);
    badMoq.solution.orders[0].orderQty = 10; // MOQ is 50

    const checkMoq = validateOrResponse({
      model: OR_MODELS.INVENTORY_CASHFLOW,
      expectedRequestId: invSample.request.requestId,
      inputs: invSample.request.inputs,
      rawResponse: badMoq,
    });
    expect(checkMoq.ok).toBe(false);
    expect(checkMoq.violations.join(" ")).toMatch(/MOQ/);
  });

  it("communicates with mockOrService over signed HTTP, retries once on 503, and trips circuit breaker", async () => {
    const client = createOrClient({
      baseUrl,
      hmacSecret: TEST_SECRET,
      serviceToken: TEST_TOKEN,
      timeoutMs: 3000,
    });

    const caps = await client.fetchCapabilities();
    expect(caps.models).toHaveLength(4);

    const optRes = await client.postOptimize({
      requestId: "live-req-1",
      model: OR_MODELS.BUDGET_ALLOCATION,
      inputs: FIXTURES.samples.budget_allocation.request.inputs,
    });
    const verified = validateOrResponse({
      model: OR_MODELS.BUDGET_ALLOCATION,
      expectedRequestId: "live-req-1",
      inputs: FIXTURES.samples.budget_allocation.request.inputs,
      rawResponse: optRes,
    });
    expect(verified.ok).toBe(true);
    expect(verified.data.status).toBe("OPTIMAL");

    // Retry once on transient 503
    let calls = 0;
    const retryClient = createOrClient({
      baseUrl: "http://mock.local",
      hmacSecret: TEST_SECRET,
      serviceToken: TEST_TOKEN,
      fetchFn: async () => {
        calls += 1;
        if (calls === 1) {
          return new Response("busy", { status: 503 });
        }
        return new Response(JSON.stringify(FIXTURES.capabilities), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    });
    const capsAfterRetry = await retryClient.fetchCapabilities();
    expect(calls).toBe(2);
    expect(capsAfterRetry.contractVersion).toBe("1.0");

    // Circuit breaker opens after threshold failures
    const failingClient = createOrClient({
      baseUrl: "http://mock.local",
      hmacSecret: TEST_SECRET,
      serviceToken: TEST_TOKEN,
      failureThreshold: 2,
      cooldownMs: 60_000,
      fetchFn: async () => {
        throw new Error("ECONNREFUSED");
      },
    });
    await expect(failingClient.fetchCapabilities()).rejects.toThrow();
    await expect(failingClient.fetchCapabilities()).rejects.toThrow();
    expect(failingClient.getCircuitState().isOpen).toBe(true);
    await expect(failingClient.fetchCapabilities()).rejects.toThrow(/circuit open/i);
  });
});
