import { describe, expect, it } from "vitest";
import fc from "fast-check";
import Decimal from "decimal.js";
import {
  ENGINE_MODELS,
  runFinancialModel,
} from "../../src/core/engine/index.js";

const D = (v) => new Decimal(String(v));

describe("Phase 4: Pure Financial Engine Unit & Property Tests (fast-check)", () => {
  it("computes exact unit economics and scenarios with decimal.js precision", () => {
    const res = runFinancialModel(ENGINE_MODELS.UNIT_ECONOMICS_SCENARIOS, {
      avgOrderValue: "500.00",
      cogsPerOrder: "200.00",
      shippingCostPerOrder: "50.00",
      returnShippingCostPerOrder: "50.00",
      returnRate: "0.20",
      paymentFeeRate: "0.02",
      cac: "40.00",
      monthlyOrders: "1000",
      monthlyFixedCosts: "50000.00",
      currency: "EGP",
    });

    // Effective rev = 500 * 0.8 = 400
    // Expected COGS = 200 * 0.8 = 160
    // Expected shipping = 50 + 0.2 * 50 = 60
    // Expected payment fee = 400 * 0.02 = 8
    // CM/order = 400 - 160 - 60 - 8 - 40 = 132
    expect(res.base.effectiveRevenuePerOrder).toBe("400.00");
    expect(res.base.expectedCogsPerOrder).toBe("160.00");
    expect(res.base.expectedShippingPerOrder).toBe("60.00");
    expect(res.base.expectedPaymentFeePerOrder).toBe("8.00");
    expect(res.base.contributionMarginPerOrder).toBe("132.00");
    expect(res.base.monthlyNetProfit).toBe("82000.00");
    // ceil(50000 / 132) = 379
    expect(res.base.breakEvenOrders).toBe("379");
    expect(res.scenarios).toHaveLength(2);
    expect(res.derivedFacts.map((f) => f.key)).toContain("monthly_net_profit");
  });

  it("satisfies unit economics accounting invariants across arbitrary valid inputs (fast-check)", () => {
    const arbInputs = fc.record({
      avgOrderValue: fc.integer({ min: 50, max: 5000 }).map((n) => `${n}.00`),
      cogsPerOrder: fc.integer({ min: 0, max: 2000 }).map((n) => `${n}.00`),
      shippingCostPerOrder: fc.integer({ min: 0, max: 200 }).map((n) => `${n}.00`),
      returnRate: fc.integer({ min: 0, max: 70 }).map((n) => (n / 100).toFixed(2)),
      paymentFeeRate: fc.integer({ min: 0, max: 10 }).map((n) => (n / 100).toFixed(2)),
      cac: fc.integer({ min: 0, max: 500 }).map((n) => `${n}.00`),
      monthlyOrders: fc.integer({ min: 1, max: 10000 }).map(String),
      monthlyFixedCosts: fc.integer({ min: 0, max: 500000 }).map((n) => `${n}.00`),
    });

    fc.assert(
      fc.property(arbInputs, (inputs) => {
        const { base } = runFinancialModel(
          ENGINE_MODELS.UNIT_ECONOMICS_SCENARIOS,
          inputs,
        );

        // Accounting identity: monthlyNetProfit = monthlyContribution - monthlyFixedCosts
        const diff = D(base.monthlyContribution)
          .minus(D(inputs.monthlyFixedCosts))
          .minus(D(base.monthlyNetProfit))
          .abs();
        expect(diff.lte(D("0.02"))).toBe(true);

        // Break-even invariant
        const cm = D(base.contributionMarginPerOrder);
        if (cm.gt(0)) {
          expect(base.breakEvenOrders).not.toBeNull();
          const covered = D(base.breakEvenOrders).mul(cm);
          // Allow small rounding drift from 2dp display of cm
          expect(
            covered.plus(D(base.breakEvenOrders).mul(D("0.01"))).gte(D(inputs.monthlyFixedCosts)),
          ).toBe(true);
        } else {
          expect(base.breakEvenOrders).toBeNull();
        }
      }),
      { numRuns: 100 },
    );
  });

  it("satisfies cashflow runway invariants across arbitrary valid inputs (fast-check)", () => {
    const arbCash = fc.record({
      availableCash: fc.integer({ min: 0, max: 1000000 }).map((n) => `${n}.00`),
      monthlyRevenue: fc.integer({ min: 0, max: 500000 }).map((n) => `${n}.00`),
      monthlyVariableCosts: fc.integer({ min: 0, max: 300000 }).map((n) => `${n}.00`),
      monthlyFixedCosts: fc.integer({ min: 0, max: 200000 }).map((n) => `${n}.00`),
      inventoryReorderCash: fc.integer({ min: 0, max: 100000 }).map((n) => `${n}.00`),
    });

    fc.assert(
      fc.property(arbCash, (inputs) => {
        const res = runFinancialModel(ENGINE_MODELS.CASHFLOW_RUNWAY, inputs);
        if (res.isCashflowPositive) {
          expect(res.monthlyNetBurn).toBe("0.00");
          expect(res.runwayMonths).toBeNull();
        } else {
          expect(D(res.monthlyNetBurn).gt(0)).toBe(true);
          expect(res.runwayMonths).not.toBeNull();
          expect(D(res.runwayMonths).gte(0)).toBe(true);
        }
      }),
      { numRuns: 80 },
    );
  });
});
