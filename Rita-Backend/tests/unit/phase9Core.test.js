import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { computeSaturationIndex } from "../../src/core/research/saturationScorer.js";
import { assertValidPaymentAdapter } from "../../src/services/payments/adapters/adapterBase.js";
import {
  getPaymentAdapter,
  listPaymentProviders,
} from "../../src/services/payments/adapters/index.js";

describe("Phase 9 Unit Tests: Saturation Scorer & Generic Payment Adapter Contract", () => {
  it("computes bounded market saturation index [0, 1] monotonically with competition", () => {
    expect(computeSaturationIndex({ competitors: [] })).toBe("0.0000");

    const low = computeSaturationIndex({
      competitors: [{ name: "Shop A", rating: 3.5, reviewCount: 10 }],
    });
    const high = computeSaturationIndex({
      competitors: Array.from({ length: 20 }, (_, i) => ({
        name: `Shop ${i}`,
        rating: 4.8,
        reviewCount: 400,
      })),
    });

    expect(new Decimal(low).gt(0)).toBe(true);
    expect(new Decimal(high).gt(new Decimal(low))).toBe(true);
    expect(new Decimal(high).lte(1)).toBe(true);
  });

  it("enforces generic payment adapter contract and exposes manual adapter", () => {
    expect(listPaymentProviders()).toContain("manual");
    const manual = getPaymentAdapter("manual");
    expect(manual.name).toBe("manual");

    expect(() => assertValidPaymentAdapter({ name: "broken" })).toThrow(
      /missing required method/,
    );
  });
});
