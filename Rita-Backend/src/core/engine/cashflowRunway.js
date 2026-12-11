import Decimal from "decimal.js";

Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

const D = (v) => new Decimal(String(v));

export const computeCashflowRunway = (inputs) => {
  const cash = D(inputs.availableCash);
  const revenue = D(inputs.monthlyRevenue);
  const variableCosts = D(inputs.monthlyVariableCosts ?? "0");
  const fixedCosts = D(inputs.monthlyFixedCosts);
  const reorderCash = D(inputs.inventoryReorderCash ?? "0");
  const currency = inputs.currency || "USD";

  if (cash.lt(0)) throw new Error("availableCash must be >= 0");
  if (revenue.lt(0)) throw new Error("monthlyRevenue must be >= 0");
  if (variableCosts.lt(0)) throw new Error("monthlyVariableCosts must be >= 0");
  if (fixedCosts.lt(0)) throw new Error("monthlyFixedCosts must be >= 0");
  if (reorderCash.lt(0)) throw new Error("inventoryReorderCash must be >= 0");

  const monthlyTotalCosts = variableCosts.plus(fixedCosts);
  const monthlyNetCashflow = revenue.minus(monthlyTotalCosts);
  const isCashflowPositive = monthlyNetCashflow.gte(0);
  const monthlyNetBurn = isCashflowPositive ? D(0) : monthlyNetCashflow.abs();
  const postReorderCash = cash.minus(reorderCash);

  let runwayMonths = null;
  if (!isCashflowPositive && monthlyNetBurn.gt(0)) {
    runwayMonths = postReorderCash.gt(0)
      ? postReorderCash.div(monthlyNetBurn).toFixed(2)
      : "0.00";
  }

  const derivedFacts = [
    {
      key: "monthly_net_cashflow",
      valueNumber: monthlyNetCashflow.toFixed(2),
      unit: "currency",
      currency,
    },
    {
      key: "monthly_net_burn",
      valueNumber: monthlyNetBurn.toFixed(2),
      unit: "currency",
      currency,
    },
  ];

  if (runwayMonths !== null) {
    derivedFacts.push({
      key: "cash_runway_months",
      valueNumber: runwayMonths,
      unit: "count",
    });
  }

  return {
    currency,
    availableCash: cash.toFixed(2),
    postReorderCash: postReorderCash.toFixed(2),
    monthlyTotalCosts: monthlyTotalCosts.toFixed(2),
    monthlyNetCashflow: monthlyNetCashflow.toFixed(2),
    monthlyNetBurn: monthlyNetBurn.toFixed(2),
    isCashflowPositive,
    runwayMonths,
    derivedFacts,
  };
};

export default computeCashflowRunway;
