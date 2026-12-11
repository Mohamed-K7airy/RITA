import Decimal from "decimal.js";
import {
  OR_MODELS,
  optimizeResponseSchema,
} from "./contractSchemas.js";

const D = (v) => new Decimal(String(v));
const TOLERANCE = D("0.01");

const verifyBudgetAllocationConstraints = (inputs, solution) => {
  const violations = [];
  const allocations = solution?.allocations;
  if (!Array.isArray(allocations)) {
    return ["solution.allocations must be an array"];
  }

  const inputMap = new Map(
    (inputs.channels || []).map((c) => [c.channelKey, c]),
  );
  const totalBudget = D(inputs.totalBudget);
  let sumSpend = D(0);

  for (const item of allocations) {
    const ch = inputMap.get(item.channelKey);
    if (!ch) {
      violations.push(`Unknown channelKey '${item.channelKey}' in solution`);
      continue;
    }

    let spend;
    try {
      spend = D(item.recommendedSpend);
    } catch {
      violations.push(`Invalid recommendedSpend for '${item.channelKey}'`);
      continue;
    }

    if (spend.lt(0)) {
      violations.push(`Negative spend for '${item.channelKey}'`);
    }
    if (ch.minSpend !== null && ch.minSpend !== undefined) {
      if (spend.plus(TOLERANCE).lt(D(ch.minSpend))) {
        violations.push(
          `Channel '${item.channelKey}' spend ${spend} < minSpend ${ch.minSpend}`,
        );
      }
    }
    if (ch.maxSpend !== null && ch.maxSpend !== undefined) {
      if (spend.minus(TOLERANCE).gt(D(ch.maxSpend))) {
        violations.push(
          `Channel '${item.channelKey}' spend ${spend} > maxSpend ${ch.maxSpend}`,
        );
      }
    }

    sumSpend = sumSpend.plus(spend);
  }

  if (sumSpend.minus(TOLERANCE).gt(totalBudget)) {
    violations.push(
      `Total allocated spend ${sumSpend.toFixed(2)} exceeds totalBudget ${totalBudget.toFixed(2)}`,
    );
  }

  return violations;
};

const verifyInventoryCashflowConstraints = (inputs, solution) => {
  const violations = [];
  const orders = solution?.orders;
  if (!Array.isArray(orders)) {
    return ["solution.orders must be an array"];
  }

  const skuMap = new Map((inputs.skus || []).map((s) => [s.sku, s]));
  const cap = D(inputs.availableWorkingCapital);
  let totalCost = D(0);

  for (const item of orders) {
    const skuDef = skuMap.get(item.sku);
    if (!skuDef) {
      violations.push(`Unknown sku '${item.sku}' in solution`);
      continue;
    }
    const qty = Number(item.orderQty);
    if (!Number.isInteger(qty) || qty < 0) {
      violations.push(`Invalid integer orderQty for '${item.sku}'`);
      continue;
    }
    if (qty > 0 && qty < (skuDef.supplierMoq ?? 1)) {
      violations.push(
        `SKU '${item.sku}' orderQty ${qty} violates MOQ ${skuDef.supplierMoq}`,
      );
    }
    const expectedCost = D(skuDef.unitCost).mul(qty);
    totalCost = totalCost.plus(expectedCost);
  }

  if (totalCost.minus(TOLERANCE).gt(cap)) {
    violations.push(
      `Total order cost ${totalCost.toFixed(2)} exceeds availableWorkingCapital ${cap.toFixed(2)}`,
    );
  }

  return violations;
};

const verifyPricingProductMixConstraints = (inputs, solution) => {
  const violations = [];
  const items = solution?.items;
  if (!Array.isArray(items)) {
    return ["solution.items must be an array"];
  }
  const skuMap = new Map((inputs.skus || []).map((s) => [s.sku, s]));

  for (const item of items) {
    const skuDef = skuMap.get(item.sku);
    if (!skuDef) {
      violations.push(`Unknown sku '${item.sku}' in solution`);
      continue;
    }
    const price = D(item.recommendedPrice);
    if (skuDef.minPrice && price.plus(TOLERANCE).lt(D(skuDef.minPrice))) {
      violations.push(`SKU '${item.sku}' price below minPrice`);
    }
    if (skuDef.maxPrice && price.minus(TOLERANCE).gt(D(skuDef.maxPrice))) {
      violations.push(`SKU '${item.sku}' price above maxPrice`);
    }
  }
  return violations;
};

const verifySalesCapacityConstraints = (inputs, solution) => {
  const violations = [];
  const assignments = solution?.assignments;
  if (!Array.isArray(assignments)) {
    return ["solution.assignments must be an array"];
  }
  const maxCap = D(inputs.maxCapacityHours);
  const used = assignments.reduce((acc, a) => acc.plus(D(a.hours ?? "0")), D(0));
  if (used.minus(TOLERANCE).gt(maxCap)) {
    violations.push(
      `Assigned capacity ${used.toFixed(2)} exceeds maxCapacityHours ${maxCap.toFixed(2)}`,
    );
  }
  return violations;
};

/**
 * Two-stage post-response verification (Architecture §3 / Q15):
 * (1) Strict Zod validation against OR Contract v1
 * (2) Independent decimal.js constraint verification on feasible solutions (Verification, NOT Optimization)
 */
export const validateOrResponse = ({
  model,
  expectedRequestId,
  inputs,
  rawResponse,
}) => {
  const parsed = optimizeResponseSchema.safeParse(rawResponse);
  if (!parsed.success) {
    return {
      ok: false,
      code: "CONTRACT_VIOLATION",
      violations: parsed.error.issues.map(
        (i) => `${i.path.join(".") || "_root"}: ${i.message}`,
      ),
    };
  }

  const data = parsed.data;
  if (expectedRequestId && data.requestId !== expectedRequestId) {
    return {
      ok: false,
      code: "CONTRACT_VIOLATION",
      violations: [
        `requestId mismatch: expected '${expectedRequestId}', received '${data.requestId}'`,
      ],
    };
  }

  // Only OPTIMAL / FEASIBLE solutions must satisfy hard input constraints
  // (RELAXED intentionally relaxes constraints; INFEASIBLE/TIMEOUT/ERROR have no feasible solution)
  if (data.status === "OPTIMAL" || data.status === "FEASIBLE") {
    let violations = [];
    if (model === OR_MODELS.BUDGET_ALLOCATION) {
      violations = verifyBudgetAllocationConstraints(inputs, data.solution);
    } else if (model === OR_MODELS.INVENTORY_CASHFLOW) {
      violations = verifyInventoryCashflowConstraints(inputs, data.solution);
    } else if (model === OR_MODELS.PRICING_PRODUCT_MIX) {
      violations = verifyPricingProductMixConstraints(inputs, data.solution);
    } else if (model === OR_MODELS.SALES_CAPACITY) {
      violations = verifySalesCapacityConstraints(inputs, data.solution);
    }

    if (violations.length > 0) {
      return {
        ok: false,
        code: "CONTRACT_VIOLATION",
        violations,
      };
    }
  }

  return { ok: true, data };
};

export default validateOrResponse;
