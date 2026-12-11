import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import {
  analyzeCsvBuffer,
  analyzeXlsxBuffer,
} from "../../src/core/data/salesAnalyzer.js";

describe("Phase 7 Unit Tests: Pure Streaming CSV & Excel Sales Analyzer", () => {
  it("aggregates CSV sales metrics with decimal.js, flags PII columns, and stores zero raw rows/PII", async () => {
    const csv = [
      "order_id,date,amount,status,sku,quantity,customer_email,phone",
      "101,2026-01-10,500.00,delivered,SKU-A,2,alice@example.com,+201012345678",
      "102,2026-01-15,300.00,returned,SKU-A,1,bob@example.com,+201112345678",
      "103,2026-02-02,400.00,delivered,SKU-B,1,carol@example.com,+201212345678",
      "104,2026-02-05,bad_amount,delivered,SKU-B,1,bad@example.com,+201512345678",
    ].join("\n");

    const res = await analyzeCsvBuffer(Buffer.from(csv, "utf8"), {
      currency: "EGP",
    });

    expect(res.piiDetected).toBe(true);
    expect(res.qualityReport.rowsRead).toBe(4);
    expect(res.qualityReport.rowsRejected).toBe(1);
    expect(res.aggregates.totalOrders).toBe(3);
    expect(res.aggregates.deliveredOrders).toBe(2);
    expect(res.aggregates.returnedOrders).toBe(1);
    expect(res.aggregates.totalGrossRevenue).toBe("1200.00");
    expect(res.aggregates.deliveredRevenue).toBe("900.00");
    expect(res.aggregates.aov).toBe("400.00");
    expect(res.aggregates.returnRate).toBe("0.3333");
    expect(res.aggregates.monthlySeries).toHaveLength(2);
    expect(res.aggregates.topSkus[0].sku).toBe("SKU-A");

    // Principle 7: ZERO raw PII leaked into output
    const serialized = JSON.stringify(res);
    expect(serialized).not.toContain("alice@example.com");
    expect(serialized).not.toContain("01012345678");
  });

  it("analyzes real Excel (.xlsx) workbook with Arabic headers", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Sales");
    ws.addRow(["رقم الطلب", "التاريخ", "الإجمالي", "الحالة", "المنتج", "الكمية"]);
    ws.addRow([1, "2026-03-01", 250, "تم التسليم", "ITEM-1", 1]);
    ws.addRow([2, "2026-03-05", 750, "مرتجع", "ITEM-2", 2]);

    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    const res = await analyzeXlsxBuffer(buffer, { currency: "SAR" });

    expect(res.piiDetected).toBe(false);
    expect(res.aggregates.totalOrders).toBe(2);
    expect(res.aggregates.returnedOrders).toBe(1);
    expect(res.aggregates.aov).toBe("500.00");
    expect(res.aggregates.returnRate).toBe("0.5000");
  });
});
