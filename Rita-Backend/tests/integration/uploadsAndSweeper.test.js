import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import ExcelJS from "exceljs";
import app from "../../src/app.js";
import FileRecord from "../../src/models/modelFile.js";
import Fact from "../../src/models/modelFact.js";
import storageService from "../../src/services/integrations/storageService.js";
import { runRetentionSweep } from "../../src/jobs/workers/retentionSweeper.js";
import {
  clearDatabase,
  startTestDb,
  stopTestDb,
} from "../setup/mongoSetup.js";
import { csrfHeaders, registerAgent } from "../setup/httpHelper.js";

describe("Phase 7 Integration Tests: Uploads, Magic Bytes, Analysis, RBAC, Isolation & Retention Sweeper", () => {
  beforeAll(async () => {
    await startTestDb();
  });

  beforeEach(async () => {
    await clearDatabase();
    storageService.clearMemoryStore();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  it("uploads & analyzes CSV and XLSX files, rejects spoofed magic bytes, and enforces tenant isolation", async () => {
    const orgA = await registerAgent({ email: "up-a@rita.test" });
    const orgB = await registerAgent({ email: "up-b@rita.test" });

    const bizA = (
      await request(app)
        .post("/api/v1/businesses")
        .set(csrfHeaders)
        .set("Cookie", orgA.cookies)
        .send({ name: "Upload Biz A", niche: "ecommerce", baseCurrency: "EGP" })
    ).body.data;

    // 1) Upload valid CSV
    const csvContent =
      "order_id,date,amount,status,sku\n1,2026-04-01,600,delivered,SKU-1\n2,2026-04-02,400,returned,SKU-1\n";

    const csvRes = await request(app)
      .post(`/api/v1/businesses/${bizA._id}/uploads/sales`)
      .set(csrfHeaders)
      .set("Cookie", orgA.cookies)
      .attach("file", Buffer.from(csvContent, "utf8"), {
        filename: "april-sales.csv",
        contentType: "text/csv",
      });

    expect(csvRes.status).toBe(201);
    expect(csvRes.body.data.file.status).toBe("ready");
    expect(csvRes.body.data.job.status).toBe("succeeded");
    expect(csvRes.body.data.analysis.status).toBe("completed");
    expect(csvRes.body.data.analysis.aggregates.aov).toBe("500.00");
    expect(csvRes.body.data.analysis.aggregates.returnRate).toBe("0.5000");

    // Derived facts persisted automatically
    const aovFact = await Fact.forTenant(orgA.organization._id).findOne({
      businessId: bizA._id,
      key: "avg_order_value",
      isCurrent: true,
    });
    expect(aovFact.toJSON().valueNumber).toBe("500.00");

    // 2) Upload valid XLSX
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Sheet1");
    ws.addRow(["order_id", "date", "amount", "status"]);
    ws.addRow([1, "2026-05-01", 300, "delivered"]);
    const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());

    const xlsxRes = await request(app)
      .post(`/api/v1/businesses/${bizA._id}/uploads/sales`)
      .set(csrfHeaders)
      .set("Cookie", orgA.cookies)
      .attach("file", xlsxBuf, {
        filename: "may-sales.xlsx",
        contentType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
    expect(xlsxRes.status).toBe(201);
    expect(xlsxRes.body.data.analysis.aggregates.aov).toBe("300.00");

    // 3) Reject spoofed binary masquerading as .csv (PNG magic bytes)
    const pngMagic = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const spoofCsv = await request(app)
      .post(`/api/v1/businesses/${bizA._id}/uploads/sales`)
      .set(csrfHeaders)
      .set("Cookie", orgA.cookies)
      .attach("file", pngMagic, {
        filename: "spoofed.csv",
        contentType: "text/csv",
      });
    expect(spoofCsv.status).toBe(400);

    // 4) Reject plain text masquerading as .xlsx
    const spoofXlsx = await request(app)
      .post(`/api/v1/businesses/${bizA._id}/uploads/sales`)
      .set(csrfHeaders)
      .set("Cookie", orgA.cookies)
      .attach("file", Buffer.from("not-an-excel-file", "utf8"), {
        filename: "fake.xlsx",
        contentType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
    expect(spoofXlsx.status).toBe(400);

    // 5) Signed download URL (short-lived, authenticated)
    const fileId = csvRes.body.data.file._id;
    const dlRes = await request(app)
      .get(`/api/v1/businesses/${bizA._id}/uploads/${fileId}/download`)
      .set("Cookie", orgA.cookies);
    expect(dlRes.status).toBe(200);
    expect(dlRes.body.data.signedUrl).toContain("sig=");

    // 6) Cross-tenant read/download/delete returns 404
    expect(
      (
        await request(app)
          .get(`/api/v1/businesses/${bizA._id}/uploads/${fileId}`)
          .set("Cookie", orgB.cookies)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .delete(`/api/v1/businesses/${bizA._id}/uploads/${fileId}`)
          .set(csrfHeaders)
          .set("Cookie", orgB.cookies)
      ).status,
    ).toBe(404);
  });

  it("enforces analyst own-delete RBAC and R-06 retentionSweeper storage-first deletion", async () => {
    const owner = await registerAgent({ email: "sweep-owner@rita.test" });
    const analyst = await registerAgent({ email: "sweep-analyst@rita.test" });

    const inv = await request(app)
      .post("/api/v1/invitations")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ email: "sweep-analyst@rita.test", role: "analyst" });
    await request(app)
      .post("/api/v1/invitations/accept")
      .set(csrfHeaders)
      .set("Cookie", analyst.cookies)
      .send({ token: inv.body.data.inviteToken });

    const biz = (
      await request(app)
        .post("/api/v1/businesses")
        .set(csrfHeaders)
        .set("Cookie", owner.cookies)
        .send({ name: "Sweep Biz", niche: "ecommerce" })
    ).body.data;

    const csvBuf = Buffer.from("order_id,amount\n1,100\n", "utf8");
    const ownerUpload = (
      await request(app)
        .post(`/api/v1/businesses/${biz._id}/uploads/sales`)
        .set(csrfHeaders)
        .set("Cookie", owner.cookies)
        .attach("file", csvBuf, {
          filename: "owner.csv",
          contentType: "text/csv",
        })
    ).body.data.file;

    // Analyst CANNOT delete owner's upload -> 403
    expect(
      (
        await request(app)
          .delete(`/api/v1/businesses/${biz._id}/uploads/${ownerUpload._id}`)
          .set(csrfHeaders)
          .set("Cookie", analyst.cookies)
      ).status,
    ).toBe(403);

    // Expire retentionUntil to test retentionSweeper
    await FileRecord.forTenant(owner.organization._id).updateOne(
      { _id: ownerUpload._id },
      { $set: { retentionUntil: new Date(Date.now() - 1000) } },
    );

    // If storage delete fails, metadata MUST stay non-deleted for safe retry (R-06)
    const failedSweep = await runRetentionSweep({
      storage: {
        deleteFile: async () => {
          throw new Error("Cloudinary 503");
        },
      },
    });
    expect(failedSweep.failed).toBe(1);
    expect(failedSweep.swept).toBe(0);
    const stillReady = await FileRecord.forTenant(
      owner.organization._id,
    ).findById(ownerUpload._id);
    expect(stillReady.status).toBe("ready");

    // When storage delete succeeds, physical object is removed FIRST then metadata marked 'deleted'
    expect(storageService.hasMemoryObject(ownerUpload.storage.publicId)).toBe(
      true,
    );
    const okSweep = await runRetentionSweep();
    expect(okSweep.swept).toBe(1);
    expect(okSweep.failed).toBe(0);
    expect(storageService.hasMemoryObject(ownerUpload.storage.publicId)).toBe(
      false,
    );

    const afterSweep = await FileRecord.forTenant(
      owner.organization._id,
    ).findById(ownerUpload._id);
    expect(afterSweep.status).toBe("deleted");
  });
});
