import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import Decimal from "decimal.js";
import { OR_CONTRACT_VERSION, OR_MODELS } from "../src/core/orBridge/contractSchemas.js";
import { verifyOrSignature } from "../src/core/orBridge/signer.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_PATH = path.resolve(
  __dirname,
  "../src/contracts/optimization/v1/fixtures.json",
);
const fixtures = JSON.parse(fs.readFileSync(FIXTURES_PATH, "utf8"));

const D = (v) => new Decimal(String(v));

const readRawBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });

/**
 * Generates a feasible contract-compliant mock response for local Node.js development
 * and contract testing without requiring the external Python OR service.
 */
const buildMockResponse = (body) => {
  const { requestId, model, inputs } = body;

  if (model === OR_MODELS.BUDGET_ALLOCATION) {
    const channels = inputs.channels || [];
    const totalBudget = D(inputs.totalBudget || "0");
    let minSum = D(0);
    for (const c of channels) {
      minSum = minSum.plus(D(c.minSpend || "0"));
    }

    if (minSum.gt(totalBudget)) {
      return {
        contractVersion: OR_CONTRACT_VERSION,
        requestId,
        modelVersion: "1.0.0",
        status: "INFEASIBLE",
        objective: null,
        solution: null,
        shadowPrices: [],
        bindingConstraints: ["total_budget"],
        relaxation: {
          suggestedTotalBudget: minSum.toFixed(2),
          deficit: minSum.minus(totalBudget).toFixed(2),
        },
        diagnostics: { solver: "mock-node-or", solveTimeMs: 4 },
        errors: [],
      };
    }

    // Allocate minSpend first, then distribute remaining budget respecting maxSpend
    let remaining = totalBudget.minus(minSum);
    const allocations = channels.map((c) => {
      const min = D(c.minSpend || "0");
      const max = c.maxSpend !== null && c.maxSpend !== undefined ? D(c.maxSpend) : totalBudget;
      const room = Decimal.max(D(0), max.minus(min));
      const add = Decimal.min(remaining, room);
      remaining = remaining.minus(add);
      const recommended = min.plus(add);
      const marginal = c.segments?.[0]?.marginalReturn
        ? D(c.segments[0].marginalReturn)
        : D("2.5");
      return {
        channelKey: c.channelKey,
        recommendedSpend: recommended.toFixed(2),
        expectedReturn: recommended.mul(marginal).toFixed(2),
      };
    });

    const totalAllocated = allocations
      .reduce((acc, a) => acc.plus(D(a.recommendedSpend)), D(0))
      .toFixed(2);
    const optimalReturn = allocations
      .reduce((acc, a) => acc.plus(D(a.expectedReturn)), D(0));
    const currentReturn = optimalReturn.mul(D("0.88"));
    const upliftPct = currentReturn.gt(0)
      ? optimalReturn.minus(currentReturn).div(currentReturn).mul(100)
      : D(0);

    return {
      contractVersion: OR_CONTRACT_VERSION,
      requestId,
      modelVersion: "1.0.0",
      status: "OPTIMAL",
      objective: {
        current: currentReturn.toFixed(2),
        optimal: optimalReturn.toFixed(2),
        upliftPct: upliftPct.toFixed(2),
      },
      solution: {
        allocations,
        totalAllocated,
      },
      shadowPrices: [{ constraint: "total_budget", value: "2.50" }],
      bindingConstraints: ["total_budget"],
      relaxation: null,
      diagnostics: { solver: "mock-node-or", solveTimeMs: 6 },
      errors: [],
    };
  }

  if (model === OR_MODELS.INVENTORY_CASHFLOW) {
    const cap = D(inputs.availableWorkingCapital || "0");
    let remaining = cap;
    const orders = (inputs.skus || []).map((sku) => {
      const cost = D(sku.unitCost);
      const moq = sku.supplierMoq ?? 1;
      const maxUnits = sku.maxDemandUnits ?? 100;
      const affordable = cost.gt(0) ? remaining.div(cost).floor().toNumber() : maxUnits;
      const qty = affordable >= moq ? Math.min(affordable, maxUnits) : 0;
      const orderCost = cost.mul(qty);
      remaining = remaining.minus(orderCost);
      return {
        sku: sku.sku,
        orderQty: qty,
        orderCost: orderCost.toFixed(2),
      };
    });
    const totalOrderCost = orders
      .reduce((acc, o) => acc.plus(D(o.orderCost)), D(0))
      .toFixed(2);

    return {
      contractVersion: OR_CONTRACT_VERSION,
      requestId,
      modelVersion: "1.0.0",
      status: "OPTIMAL",
      objective: {
        current: "1000.00",
        optimal: "1500.00",
        upliftPct: "50.00",
      },
      solution: { orders, totalOrderCost },
      shadowPrices: [],
      bindingConstraints: [],
      relaxation: null,
      diagnostics: { solver: "mock-node-or", solveTimeMs: 5 },
      errors: [],
    };
  }

  return {
    contractVersion: OR_CONTRACT_VERSION,
    requestId,
    modelVersion: "1.0.0",
    status: "OPTIMAL",
    objective: { current: "100.00", optimal: "120.00", upliftPct: "20.00" },
    solution:
      model === OR_MODELS.PRICING_PRODUCT_MIX
        ? {
            items: (inputs.skus || []).map((s) => ({
              sku: s.sku,
              recommendedPrice: String(s.currentPrice),
            })),
          }
        : { assignments: [] },
    shadowPrices: [],
    bindingConstraints: [],
    relaxation: null,
    diagnostics: { solver: "mock-node-or", solveTimeMs: 5 },
    errors: [],
  };
};

export const createMockOrServer = ({
  hmacSecret = "mock-or-hmac-secret-at-least-32-chars",
  serviceToken = "mock-or-service-token",
  customHandler = null,
} = {}) => {
  const sendJson = (res, status, data) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  };

  return http.createServer(async (req, res) => {
    if (serviceToken && req.headers.authorization !== `Bearer ${serviceToken}`) {
      return sendJson(res, 401, { error: "Unauthorized service token" });
    }

    if (req.method === "GET" && req.url === "/v1/capabilities") {
      return sendJson(res, 200, fixtures.capabilities);
    }

    if (req.method === "POST" && req.url === "/v1/optimize") {
      const rawBody = await readRawBody(req);
      const validSig = verifyOrSignature({
        timestamp: req.headers["x-timestamp"],
        signature: req.headers["x-signature"],
        rawBody,
        secret: hmacSecret,
      });

      if (!validSig) {
        return sendJson(res, 401, { error: "Invalid HMAC signature" });
      }

      const body = JSON.parse(rawBody);
      if (typeof customHandler === "function") {
        const custom = await customHandler(body, req, res);
        if (custom === false) return; // handler already wrote response
        if (custom) return sendJson(res, 200, custom);
      }

      return sendJson(res, 200, buildMockResponse(body));
    }

    return sendJson(res, 404, { error: "Not found" });
  });
};

// Standalone CLI execution for local development
const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const port = Number(process.env.MOCK_OR_PORT || 8001);
  const server = createMockOrServer({
    hmacSecret: process.env.OR_HMAC_SECRET || "mock-or-hmac-secret-at-least-32-chars",
    serviceToken: process.env.OR_SERVICE_TOKEN || "mock-or-service-token",
  });
  server.listen(port, "127.0.0.1", () => {
    console.log(`Mock OR service listening on http://127.0.0.1:${port}`);
  });
}
