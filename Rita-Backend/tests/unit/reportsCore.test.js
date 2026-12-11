import { describe, expect, it } from "vitest";
import { buildReportPayload } from "../../src/core/reports/payloadBuilder.js";
import { buildDocxBuffer } from "../../src/core/reports/docxBuilder.js";
import { renderPdfBuffer } from "../../src/core/reports/pdfRenderer.js";

describe("Phase 8 Unit Tests: Report Payload Gate, Bilingual DOCX & PDF Renderers", () => {
  const sampleBiz = {
    name: "Nile Apparel",
    niche: "ecommerce",
    baseCurrency: "EGP",
    stage: "growth",
  };

  const verifiedComp = {
    _id: "507f1f77bcf86cd799439011",
    kind: "engine",
    model: "unit_economics_scenarios",
    modelVersion: "1.0.0",
    status: "completed",
    output: {
      base: {
        contributionMarginPerOrder: "132.00",
        monthlyNetProfit: "82000.00",
      },
    },
  };

  it("blocks export gate when computation failed or unverified numbers exist", () => {
    const failedRes = buildReportPayload({
      business: sampleBiz,
      computations: [{ ...verifiedComp, status: "failed" }],
    });
    expect(failedRes.passedGate).toBe(false);
    expect(failedRes.trustSummary.unverified).toBeGreaterThan(0);

    const unverifiedRes = buildReportPayload({
      business: sampleBiz,
      computations: [verifiedComp],
      extraUnverifiedCount: 1,
    });
    expect(unverifiedRes.passedGate).toBe(false);
  });

  it("generates valid bilingual RTL Word (.docx) and PDF buffers", async () => {
    const built = buildReportPayload({
      business: sampleBiz,
      computations: [verifiedComp],
      actionPlan: {
        version: 1,
        status: "active",
        steps: [
          {
            order: 1,
            title: { en: "Confirm COD orders", ar: "تأكيد طلبات الدفع عند الاستلام" },
            description: { en: "Send WhatsApp", ar: "إرسال رسالة واتساب" },
            status: "in_progress",
          },
        ],
      },
      locale: "ar",
    });

    expect(built.passedGate).toBe(true);
    expect(built.trustSummary.verified).toBe(2);

    const docxBuf = await buildDocxBuffer(built.payload);
    expect(Buffer.isBuffer(docxBuf)).toBe(true);
    expect(docxBuf.length).toBeGreaterThan(1000);
    // DOCX is a ZIP archive starting with PK\x03\x04
    expect(docxBuf[0]).toBe(0x50);
    expect(docxBuf[1]).toBe(0x4b);

    const pdfBuf = await renderPdfBuffer(built.payload);
    expect(pdfBuf.subarray(0, 8).toString("utf8")).toBe("%PDF-1.4");
  });
});
