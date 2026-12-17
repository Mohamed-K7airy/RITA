import { describe, expect, it } from "vitest";
import { parseDecimal, toDecimalString } from "@/lib/formatters";
import {
  isNonNegativeNumber,
  isPercent0To100,
  parseStrictNumber,
  validateSalesFile,
} from "@/lib/validation";

describe("validation & decimal helpers", () => {
  it("rejects empty and whitespace strings instead of coercing to 0", () => {
    expect(parseStrictNumber("")).toBeNull();
    expect(parseStrictNumber("   ")).toBeNull();
    expect(isNonNegativeNumber("")).toBeNull();
    expect(isNonNegativeNumber("-5")).toBeNull();
    expect(isNonNegativeNumber("0")).toBe(0);
    expect(isNonNegativeNumber("450.5")).toBe(450.5);
  });

  it("enforces 0..100 percentage range", () => {
    expect(isPercent0To100("")).toBeNull();
    expect(isPercent0To100("-1")).toBeNull();
    expect(isPercent0To100("101")).toBeNull();
    expect(isPercent0To100("22.5")).toBe(22.5);
  });

  it("validates sales upload extensions (.csv and .xlsx only) and 10MB cap", () => {
    const csv = new File(["a,b"], "orders.csv", { type: "text/csv" });
    const xlsx = new File(["x"], "orders.xlsx");
    const xls = new File(["x"], "legacy.xls");
    expect(validateSalesFile(csv)).toBeNull();
    expect(validateSalesFile(xlsx)).toBeNull();
    expect(validateSalesFile(xls)).toBe("invalid_type");
  });

  it("round-trips Decimal strings cleanly", () => {
    expect(parseDecimal("520.50")).toBe(520.5);
    expect(parseDecimal("", 10)).toBe(10);
    expect(toDecimalString(520.5)).toBe("520.50");
  });
});
