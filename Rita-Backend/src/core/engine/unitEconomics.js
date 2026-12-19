import Decimal from "decimal.js";

Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

const D = (v) => new Decimal(String(v));

const clampRatio = (dec, min = 0, max = 0.9999) => {
  if (dec.lt(min)) return D(min);
  if (dec.gt(max)) return D(max);
  return dec;
};

const evaluateSingleScenario = ({
  avgOrderValue,
  cogsPerOrder,
  shippingCostPerOrder,
  returnShippingCostPerOrder,
  returnRate,
  paymentFeeRate,
  cac,
  monthlyOrders,
  monthlyFixedCosts,
  returnRecoveryRate = "1",
}) => {
  const aov = D(avgOrderValue);
  const cogs = D(cogsPerOrder);
  const ship = D(shippingCostPerOrder);
  const retShip = D(returnShippingCostPerOrder ?? shippingCostPerOrder);
  const retRate = D(returnRate);
  const payFee = D(paymentFeeRate ?? "0");
  const cacDec = D(cac ?? "0");
  const orders = D(monthlyOrders);
  const fixed = D(monthlyFixedCosts);
  const recovery = D(returnRecoveryRate);

  if (aov.lte(0)) throw new Error("avgOrderValue must be > 0");
  if (cogs.lt(0)) throw new Error("cogsPerOrder must be >= 0");
  if (ship.lt(0) || retShip.lt(0)) throw new Error("shipping costs must be >= 0");
  if (retRate.lt(0) || retRate.gte(1)) {
    throw new Error("returnRate must be in [0, 1)");
  }
  if (payFee.lt(0) || payFee.gte(1)) {
    throw new Error("paymentFeeRate must be in [0, 1)");
  }
  if (cacDec.lt(0)) throw new Error("cac must be >= 0");
  if (orders.lte(0)) throw new Error("monthlyOrders must be > 0");
  if (fixed.lt(0)) throw new Error("monthlyFixedCosts must be >= 0");
  if (recovery.lt(0) || recovery.gt(1)) {
    throw new Error("returnRecoveryRate must be in [0, 1]");
  }

  const deliveredRate = D(1).minus(retRate);
  const effectiveRevenuePerOrder = aov.mul(deliveredRate);
  // Returned items incur (1 - recovery) unrecovered COGS
  const expectedCogsPerOrder = cogs.mul(
    deliveredRate.plus(retRate.mul(D(1).minus(recovery))),
  );
  const expectedShippingPerOrder = ship.plus(retRate.mul(retShip));
  const expectedPaymentFeePerOrder = effectiveRevenuePerOrder.mul(payFee);

  const contributionMarginPerOrder = effectiveRevenuePerOrder
    .minus(expectedCogsPerOrder)
    .minus(expectedShippingPerOrder)
    .minus(expectedPaymentFeePerOrder)
    .minus(cacDec);

  const contributionMarginRatio = contributionMarginPerOrder.div(aov);

  const monthlyGrossRevenue = aov.mul(orders);
  const monthlyEffectiveRevenue = effectiveRevenuePerOrder.mul(orders);
  const monthlyContribution = contributionMarginPerOrder.mul(orders);
  const monthlyNetProfit = monthlyContribution.minus(fixed);
  const monthlyExpenses = monthlyEffectiveRevenue.minus(monthlyNetProfit);
  const netMarginRatio = monthlyEffectiveRevenue.gt(0)
    ? monthlyNetProfit.div(monthlyEffectiveRevenue)
    : D(0);

  const preCacMarginPerOrder = effectiveRevenuePerOrder
    .minus(expectedCogsPerOrder)
    .minus(expectedShippingPerOrder)
    .minus(expectedPaymentFeePerOrder);
  const breakevenCpa = preCacMarginPerOrder.gt(0) ? preCacMarginPerOrder : D(0);
  const breakevenRoas = breakevenCpa.gt(0) ? aov.div(breakevenCpa) : D(0);

  const breakEvenOrders = contributionMarginPerOrder.gt(0)
    ? fixed.div(contributionMarginPerOrder).ceil()
    : null;

  return {
    deliveredOrderRate: deliveredRate.toFixed(4),
    effectiveRevenuePerOrder: effectiveRevenuePerOrder.toFixed(2),
    expectedCogsPerOrder: expectedCogsPerOrder.toFixed(2),
    expectedShippingPerOrder: expectedShippingPerOrder.toFixed(2),
    expectedPaymentFeePerOrder: expectedPaymentFeePerOrder.toFixed(2),
    contributionMarginPerOrder: contributionMarginPerOrder.toFixed(2),
    netMarginPerOrder: contributionMarginPerOrder.toFixed(2),
    contributionMarginRatio: contributionMarginRatio.toFixed(4),
    breakevenCpa: breakevenCpa.toFixed(2),
    breakevenRoas: breakevenRoas.toFixed(4),
    monthlyGrossRevenue: monthlyGrossRevenue.toFixed(2),
    monthlyEffectiveRevenue: monthlyEffectiveRevenue.toFixed(2),
    monthlyExpenses: monthlyExpenses.toFixed(2),
    monthlyContribution: monthlyContribution.toFixed(2),
    monthlyNetProfit: monthlyNetProfit.toFixed(2),
    netMarginRatio: netMarginRatio.toFixed(4),
    breakEvenOrders: breakEvenOrders ? breakEvenOrders.toFixed(0) : null,
  };
};

const DEFAULT_SCENARIO_DELTAS = [
  { name: "conservative", aovDeltaPct: "-0.05", returnRateDeltaPct: "0.15", cacDeltaPct: "0.10" },
  { name: "optimistic", aovDeltaPct: "0.08", returnRateDeltaPct: "-0.25", cacDeltaPct: "-0.10" },
];

export const computeUnitEconomicsScenarios = (inputs) => {
  const base = evaluateSingleScenario(inputs);
  const currency = inputs.currency || "USD";

  const scenarioDefs =
    Array.isArray(inputs.scenarios) && inputs.scenarios.length > 0
      ? inputs.scenarios
      : DEFAULT_SCENARIO_DELTAS;

  const scenarios = scenarioDefs.map((delta) => {
    const mult = (pct) => D(1).plus(D(pct ?? "0"));
    const adjusted = {
      ...inputs,
      avgOrderValue: D(inputs.avgOrderValue).mul(mult(delta.aovDeltaPct)).toFixed(4),
      cogsPerOrder: D(inputs.cogsPerOrder).mul(mult(delta.cogsDeltaPct)).toFixed(4),
      returnRate: clampRatio(
        D(inputs.returnRate).mul(mult(delta.returnRateDeltaPct)),
      ).toFixed(4),
      cac: D(inputs.cac ?? "0").mul(mult(delta.cacDeltaPct)).toFixed(4),
      monthlyFixedCosts: D(inputs.monthlyFixedCosts)
        .mul(mult(delta.fixedCostsDeltaPct))
        .toFixed(4),
    };
    return {
      name: delta.name,
      assumptions: {
        avgOrderValue: adjusted.avgOrderValue,
        returnRate: adjusted.returnRate,
        cac: adjusted.cac,
      },
      metrics: evaluateSingleScenario(adjusted),
    };
  });

  const derivedFacts = [
    {
      key: "contribution_margin_per_order",
      valueNumber: base.contributionMarginPerOrder,
      unit: "currency",
      currency,
    },
    {
      key: "contribution_margin_ratio",
      valueNumber: base.contributionMarginRatio,
      unit: "ratio",
    },
    {
      key: "monthly_net_profit",
      valueNumber: base.monthlyNetProfit,
      unit: "currency",
      currency,
    },
    {
      key: "net_margin_ratio",
      valueNumber: base.netMarginRatio,
      unit: "ratio",
    },
  ];

  if (base.breakEvenOrders !== null) {
    derivedFacts.push({
      key: "break_even_orders",
      valueNumber: base.breakEvenOrders,
      unit: "count",
    });
  }

  return {
    currency,
    base,
    scenarios,
    derivedFacts,
  };
};

export default computeUnitEconomicsScenarios;
