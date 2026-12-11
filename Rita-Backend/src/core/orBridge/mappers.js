import Decimal from "decimal.js";
import { OR_MODELS } from "./contractSchemas.js";

const D = (v) => new Decimal(String(v));

const getFactNumber = (factsMap, key, fallback = null) => {
  const fact = factsMap.get(key);
  if (!fact || fact.valueNumber === undefined || fact.valueNumber === null) {
    return fallback;
  }
  return String(fact.valueNumber);
};

/**
 * Maps domain entities into strictly anonymized canonical OR inputs.
 * Zero PII, zero tenant IDs, zero business display names cross the boundary.
 */
export const buildOrInputs = (
  model,
  { facts = [], products = [], channels = [], overrides = {} },
) => {
  const factsMap = new Map(facts.map((f) => [f.key, f]));

  switch (model) {
    case OR_MODELS.BUDGET_ALLOCATION: {
      const activeChannels = channels.filter((c) => c.isActive !== false);
      if (activeChannels.length === 0) {
        throw new Error(
          "budget_allocation requires at least one active marketing channel",
        );
      }

      const mappedChannels = activeChannels.map((c) => ({
        channelKey: c.key,
        currentSpend: String(c.currentSpend),
        minSpend: c.minSpend !== null && c.minSpend !== undefined ? String(c.minSpend) : "0",
        maxSpend: c.maxSpend !== null && c.maxSpend !== undefined ? String(c.maxSpend) : null,
        segments: (c.responseCurve?.segments || []).map((s) => ({
          upTo: String(s.upTo),
          marginalReturn: String(s.marginalReturn),
        })),
      }));

      const sumCurrentSpend = mappedChannels
        .reduce((acc, ch) => acc.plus(D(ch.currentSpend)), D(0))
        .toFixed(2);

      const totalBudget =
        overrides.totalBudget ??
        getFactNumber(factsMap, "monthly_ad_budget", sumCurrentSpend);

      return {
        totalBudget: String(totalBudget),
        channels: mappedChannels,
      };
    }

    case OR_MODELS.PRICING_PRODUCT_MIX: {
      const activeProducts = products.filter(
        (p) => p.isActive !== false && p.isDeleted !== true,
      );
      if (activeProducts.length === 0) {
        throw new Error(
          "pricing_product_mix requires at least one active product",
        );
      }
      return {
        skus: activeProducts.map((p) => ({
          sku: p.sku,
          currentPrice: String(p.price),
          unitCost: String(p.unitCost),
          expectedReturnRate:
            p.expectedReturnRate !== null && p.expectedReturnRate !== undefined
              ? String(p.expectedReturnRate)
              : "0",
          minPrice: overrides.minPriceBySku?.[p.sku] ?? String(p.unitCost),
          maxPrice:
            overrides.maxPriceBySku?.[p.sku] ??
            D(p.price).mul(D("1.5")).toFixed(2),
        })),
      };
    }

    case OR_MODELS.INVENTORY_CASHFLOW: {
      const activeProducts = products.filter(
        (p) => p.isActive !== false && p.isDeleted !== true,
      );
      if (activeProducts.length === 0) {
        throw new Error(
          "inventory_cashflow requires at least one active product",
        );
      }
      const availableWorkingCapital =
        overrides.availableWorkingCapital ??
        getFactNumber(factsMap, "available_working_capital");
      if (availableWorkingCapital === null) {
        throw new Error(
          "inventory_cashflow requires 'available_working_capital' fact or override",
        );
      }

      return {
        availableWorkingCapital: String(availableWorkingCapital),
        skus: activeProducts.map((p) => ({
          sku: p.sku,
          unitCost: String(p.unitCost),
          unitMargin: D(p.price).minus(D(p.unitCost)).toFixed(2),
          onHand: p.inventory?.onHand ?? 0,
          supplierMoq: p.inventory?.supplierMoq ?? 1,
          leadTimeDays: p.inventory?.leadTimeDays ?? 0,
          maxDemandUnits: overrides.maxDemandBySku?.[p.sku] ?? 500,
        })),
      };
    }

    case OR_MODELS.SALES_CAPACITY: {
      const maxCapacityHours =
        overrides.maxCapacityHours ??
        getFactNumber(factsMap, "monthly_sales_capacity_hours");
      if (maxCapacityHours === null) {
        throw new Error(
          "sales_capacity requires 'monthly_sales_capacity_hours' fact or override",
        );
      }
      return {
        maxCapacityHours: String(maxCapacityHours),
        channels: overrides.channels || [],
      };
    }

    default:
      throw new Error(`Unsupported OR model: ${model}`);
  }
};
