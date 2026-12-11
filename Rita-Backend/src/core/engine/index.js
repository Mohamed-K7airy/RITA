import { computeUnitEconomicsScenarios } from "./unitEconomics.js";
import { computeCashflowRunway } from "./cashflowRunway.js";

export const ENGINE_VERSION = "1.0.0";

export const ENGINE_MODELS = Object.freeze({
  UNIT_ECONOMICS_SCENARIOS: "unit_economics_scenarios",
  CASHFLOW_RUNWAY: "cashflow_runway",
});

export const ENGINE_MODEL_VALUES = Object.freeze(Object.values(ENGINE_MODELS));

export const runFinancialModel = (model, inputs) => {
  switch (model) {
    case ENGINE_MODELS.UNIT_ECONOMICS_SCENARIOS:
      return computeUnitEconomicsScenarios(inputs);
    case ENGINE_MODELS.CASHFLOW_RUNWAY:
      return computeCashflowRunway(inputs);
    default:
      throw new Error(`Unsupported financial engine model: ${model}`);
  }
};
