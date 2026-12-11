import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../../src/app.js";
import Computation from "../../src/models/modelComputation.js";
import Fact from "../../src/models/modelFact.js";
import * as computeService from "../../src/services/computeService.js";
import { createOrClient } from "../../src/services/integrations/orClient.js";
import { createMockOrServer } from "../../scripts/mockOrService.js";
import { OR_CONTRACT_VERSION, OR_MODELS } from "../../src/core/orBridge/contractSchemas.js";
import {
  clearDatabase,
  startTestDb,
  stopTestDb,
} from "../setup/mongoSetup.js";
import { csrfHeaders, registerAgent } from "../setup/httpHelper.js";

const SECRET = "integration-or-hmac-secret-32-chars-min";
const TOKEN = "integration-or-token";

describe("Phase 4 & 5 Integration Tests: Engine, Caching, OR Bridge & Tenant Isolation", () => {
  let mockServer;
  let mockUrl;
  let customMode = null;

  beforeAll(async () => {
    await startTestDb();
    mockServer = createMockOrServer({
      hmacSecret: SECRET,
      serviceToken: TOKEN,
      customHandler: (body) => {
        if (customMode === "CONTRACT_VIOLATION") {
          return {
            contractVersion: OR_CONTRACT_VERSION,
            requestId: body.requestId,
            modelVersion: "1.0.0",
            status: "OPTIMAL",
            objective: { current: "100", optimal: "200", upliftPct: "100" },
            solution: {
              allocations: [
                {
                  channelKey: body.inputs.channels[0].channelKey,
                  recommendedSpend: "999999.00", // Violates totalBudget!
                },
              ],
            },
            diagnostics: { solver: "bad-mock", solveTimeMs: 3 },
          };
        }
        return null;
      },
    });
    await new Promise((resolve) => mockServer.listen(0, "127.0.0.1", resolve));
    const { port } = mockServer.address();
    mockUrl = `http://127.0.0.1:${port}`;
  });

  beforeEach(async () => {
    await clearDatabase();
    customMode = null;
  });

  afterAll(async () => {
    await new Promise((resolve) => mockServer.close(resolve));
    await stopTestDb();
  });

  it("runs engine computation, persists computed facts atomically, serves cache, and enforces immutability & tenant isolation", async () => {
    const orgA = await registerAgent({ email: "comp-a@rita.test" });
    const orgB = await registerAgent({ email: "comp-b@rita.test" });

    const bizA = (
      await request(app)
        .post("/api/v1/businesses")
        .set(csrfHeaders)
        .set("Cookie", orgA.cookies)
        .send({ name: "Engine Biz A", niche: "ecommerce", baseCurrency: "EGP" })
    ).body.data;

    const payload = {
      model: "unit_economics_scenarios",
      inputs: {
        avgOrderValue: "500.00",
        cogsPerOrder: "200.00",
        shippingCostPerOrder: "50.00",
        returnRate: "0.20",
        paymentFeeRate: "0.02",
        cac: "40.00",
        monthlyOrders: "1000",
        monthlyFixedCosts: "50000.00",
      },
    };

    const run1 = await request(app)
      .post(`/api/v1/businesses/${bizA._id}/computations/engine`)
      .set(csrfHeaders)
      .set("Cookie", orgA.cookies)
      .send(payload);

    expect(run1.status).toBe(201);
    expect(run1.body.data.cached).toBe(false);
    expect(run1.body.data.computation.output.base.monthlyNetProfit).toBe(
      "82000.00",
    );
    expect(run1.body.data.derivedFacts.length).toBeGreaterThanOrEqual(4);
    expect(run1.body.data.derivedFacts[0].provenanceType).toBe("computed");
    expect(run1.body.data.derivedFacts[0].computationId).toBe(
      run1.body.data.computation._id,
    );

    // Same inputs -> cache hit (200)
    const run2 = await request(app)
      .post(`/api/v1/businesses/${bizA._id}/computations/engine`)
      .set(csrfHeaders)
      .set("Cookie", orgA.cookies)
      .send(payload);

    expect(run2.status).toBe(200);
    expect(run2.body.data.cached).toBe(true);
    expect(run2.body.data.computation._id).toBe(run1.body.data.computation._id);

    // Computation is immutable
    await expect(
      Computation.forTenant(orgA.organization._id).deleteMany({}),
    ).rejects.toThrow(/immutable/);

    // Cross-tenant read returns 404
    const crossRead = await request(app)
      .get(
        `/api/v1/businesses/${bizA._id}/computations/${run1.body.data.computation._id}`,
      )
      .set("Cookie", orgB.cookies);
    expect(crossRead.status).toBe(404);
  });

  it("handles OPTIMAL, INFEASIBLE, CONTRACT_VIOLATION, and network failure via OR Bridge", async () => {
    const owner = await registerAgent({ email: "or-owner@rita.test" });

    const biz = (
      await request(app)
        .post("/api/v1/businesses")
        .set(csrfHeaders)
        .set("Cookie", owner.cookies)
        .send({ name: "OR Store", niche: "ecommerce", baseCurrency: "EGP" })
    ).body.data;

    // Seed two marketing channels
    await request(app)
      .post(`/api/v1/businesses/${biz._id}/channels`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        key: "meta_retargeting",
        label: { en: "Meta Retargeting" },
        type: "retargeting",
        currentSpend: "3000.00",
        minSpend: "1000.00",
        maxSpend: "6000.00",
      });

    await request(app)
      .post(`/api/v1/businesses/${biz._id}/channels`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        key: "meta_acquisition",
        label: { en: "Meta Acquisition" },
        type: "acquisition",
        currentSpend: "7000.00",
        minSpend: "2000.00",
        maxSpend: "8000.00",
      });

    const orClient = createOrClient({
      baseUrl: mockUrl,
      hmacSecret: SECRET,
      serviceToken: TOKEN,
    });

    // 1) OPTIMAL -> saved + optimized facts created
    const optimal = await computeService.runOptimization({
      organizationId: owner.organization._id,
      businessId: biz._id,
      businessCurrency: "EGP",
      model: OR_MODELS.BUDGET_ALLOCATION,
      overrides: { totalBudget: "10000.00" },
      userId: owner.user._id,
      orClient,
    });
    expect(optimal.computation.solverStatus).toBe("OPTIMAL");
    expect(optimal.derivedFacts.length).toBeGreaterThan(0);
    expect(optimal.derivedFacts[0].provenanceType).toBe("optimized");

    // 2) INFEASIBLE (totalBudget 1500 < sum(minSpend)=3000) -> saved as completed business result with ZERO facts
    const infeasible = await computeService.runOptimization({
      organizationId: owner.organization._id,
      businessId: biz._id,
      businessCurrency: "EGP",
      model: OR_MODELS.BUDGET_ALLOCATION,
      overrides: { totalBudget: "1500.00" },
      userId: owner.user._id,
      orClient,
    });
    expect(infeasible.computation.status).toBe("completed");
    expect(infeasible.computation.solverStatus).toBe("INFEASIBLE");
    expect(infeasible.derivedFacts).toHaveLength(0);

    // 3) CONTRACT_VIOLATION -> rejected (502) and NOT saved
    customMode = "CONTRACT_VIOLATION";
    const beforeCount = await Computation.forTenant(
      owner.organization._id,
    ).countDocuments({});
    await expect(
      computeService.runOptimization({
        organizationId: owner.organization._id,
        businessId: biz._id,
        businessCurrency: "EGP",
        model: OR_MODELS.BUDGET_ALLOCATION,
        overrides: { totalBudget: "9000.00" },
        useCache: false,
        userId: owner.user._id,
        orClient,
      }),
    ).rejects.toMatchObject({ statusCode: 502 });

    const afterViolationCount = await Computation.forTenant(
      owner.organization._id,
    ).countDocuments({});
    expect(afterViolationCount).toBe(beforeCount);

    // 4) Transport error -> saved with status:'failed' and ZERO derived facts
    const brokenClient = createOrClient({
      baseUrl: "http://unreachable.local",
      hmacSecret: SECRET,
      serviceToken: TOKEN,
      fetchFn: async () => {
        throw new Error("Network down");
      },
    });
    const factCountBefore = await Fact.forTenant(
      owner.organization._id,
    ).countDocuments({});

    await expect(
      computeService.runOptimization({
        organizationId: owner.organization._id,
        businessId: biz._id,
        businessCurrency: "EGP",
        model: OR_MODELS.BUDGET_ALLOCATION,
        overrides: { totalBudget: "8500.00" },
        useCache: false,
        userId: owner.user._id,
        orClient: brokenClient,
      }),
    ).rejects.toMatchObject({ statusCode: 504 });

    const failedComp = await Computation.forTenant(owner.organization._id)
      .findOne({ status: "failed" })
      .sort({ createdAt: -1 });
    expect(failedComp).not.toBeNull();
    expect(
      await Fact.forTenant(owner.organization._id).countDocuments({}),
    ).toBe(factCountBefore);
  });
});
