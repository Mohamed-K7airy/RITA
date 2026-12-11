import crypto from "crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../../src/app.js";
import User from "../../src/models/modelUser.js";
import Fact from "../../src/models/modelFact.js";
import ActivityLog from "../../src/models/modelActivityLog.js";
import Organization from "../../src/models/modelOrganization.js";
import storageService from "../../src/services/integrations/storageService.js";
import {
  clearDatabase,
  startTestDb,
  stopTestDb,
} from "../setup/mongoSetup.js";
import { csrfHeaders, registerAgent } from "../setup/httpHelper.js";

const signWebhook = (rawJson) =>
  crypto
    .createHmac("sha256", process.env.PAYMENT_WEBHOOK_SECRET)
    .update(rawJson)
    .digest("hex");

describe("Phase 9 Integration Tests: Research, Billing Webhooks, Q10 DataRequests & Platform Admin Break-Glass", () => {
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

  it("handles manual market research (Q4), raw-body idempotent payment webhooks, Q10 data export/deletion, and break-glass admin", async () => {
    const owner = await registerAgent({ email: "p9-owner@rita.test" });
    const orgB = await registerAgent({ email: "p9-orgb@rita.test" });
    const admin = await registerAgent({ email: "p9-admin@rita.test" });

    await User.updateOne(
      { _id: admin.user._id },
      { $set: { platformRole: "platform_admin" } },
    );

    const biz = (
      await request(app)
        .post("/api/v1/businesses")
        .set(csrfHeaders)
        .set("Cookie", owner.cookies)
        .send({ name: "Cairo Retail", niche: "retail", baseCurrency: "EGP" })
    ).body.data;

    // Seed a fact so we can verify export + cascade deletion
    await request(app)
      .post(`/api/v1/businesses/${biz._id}/facts`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        facts: [
          {
            key: "monthly_revenue",
            valueNumber: "150000.00",
            unit: "currency",
            currency: "EGP",
            provenanceType: "user_data",
            sourceRef: "Owner input",
            confidence: 1,
          },
        ],
      });

    // ─── 1) Market Research (Q4) ───
    const blockedTrends = await request(app)
      .post(`/api/v1/businesses/${biz._id}/research`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ source: "google_trends", query: "sneakers cairo" });
    expect(blockedTrends.status).toBe(400);

    const manualSignal = await request(app)
      .post(`/api/v1/businesses/${biz._id}/research`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        source: "manual",
        query: "sneakers nasr city",
        competitors: [
          { name: "Competitor 1", rating: 4.5, reviewCount: 150 },
          { name: "Competitor 2", rating: 4.1, reviewCount: 80 },
        ],
        trendSeries: { note: "Manual Q2 seasonal peak" },
      });
    expect(manualSignal.status).toBe(201);
    expect(Number(manualSignal.body.data.saturationIndex)).toBeGreaterThan(0);

    // ─── 2) Billing & Raw-Body Idempotent Webhooks ───
    const checkout = await request(app)
      .post("/api/v1/billing/checkout")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ planCode: "weekly_followup", provider: "manual" });
    expect(checkout.status).toBe(201);
    expect(checkout.body.data.reference).toMatch(/^MAN-/);

    const webhookBody = JSON.stringify({
      type: "payment.succeeded",
      eventId: "evt_001",
      paymentId: "pay_001",
      amount: "79.00",
      currency: "USD",
      status: "paid",
      metadata: {
        organizationId: owner.organization._id,
        planCode: "weekly_followup",
      },
    });

    // Bad signature -> 401
    const badWh = await request(app)
      .post("/api/v1/webhooks/payments/manual")
      .set("Content-Type", "application/json")
      .set("x-payment-signature", "deadbeef")
      .send(webhookBody);
    expect(badWh.status).toBe(401);

    // Valid raw-body webhook -> 201 + updates org planLimits atomically
    const goodWh = await request(app)
      .post("/api/v1/webhooks/payments/manual")
      .set("Content-Type", "application/json")
      .set("x-payment-signature", signWebhook(webhookBody))
      .send(webhookBody);
    expect(goodWh.status).toBe(201);
    expect(goodWh.body.data.duplicate).toBe(false);

    const upgradedOrg = await Organization.findById(owner.organization._id);
    expect(upgradedOrg.planLimits.aiMessagesPerMonth).toBe(1500);

    // Replaying same webhook event -> 200 idempotent duplicate
    const replayWh = await request(app)
      .post("/api/v1/webhooks/payments/manual")
      .set("Content-Type", "application/json")
      .set("x-payment-signature", signWebhook(webhookBody))
      .send(webhookBody);
    expect(replayWh.status).toBe(200);
    expect(replayWh.body.data.duplicate).toBe(true);

    // ─── 3) Q10 Data Requests: Export & Safe Confirmed Deletion ───
    const exportReq = await request(app)
      .post("/api/v1/data-requests")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ type: "export", scope: "organization" });
    expect(exportReq.status).toBe(201);
    expect(exportReq.body.data.dataRequest.status).toBe("completed");
    const exportId = exportReq.body.data.dataRequest._id;

    // Owner gets temporary signed download URL
    const dlExport = await request(app)
      .get(`/api/v1/data-requests/${exportId}/download`)
      .set("Cookie", owner.cookies);
    expect(dlExport.status).toBe(200);
    expect(dlExport.body.data.signedUrl).toContain("sig=");

    // Org B NEVER allowed to access Org A's export (Q10 #10) -> 404
    const crossExport = await request(app)
      .get(`/api/v1/data-requests/${exportId}/download`)
      .set("Cookie", orgB.cookies);
    expect(crossExport.status).toBe(404);

    // Org-level deletion blocked by active subscription / financial retention obligation (Q10 #8)
    const blockedOrgDel = await request(app)
      .post("/api/v1/data-requests")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ type: "deletion", scope: "organization" });
    expect(blockedOrgDel.status).toBe(201);
    expect(blockedOrgDel.body.data.dataRequest.status).toBe("rejected");
    expect(blockedOrgDel.body.data.dataRequest.retentionCheck.passed).toBe(
      false,
    );

    // Business-level deletion: awaiting_confirmation -> confirm -> safe batched cascade deletion
    const bizDelReq = await request(app)
      .post("/api/v1/data-requests")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        type: "deletion",
        scope: "business",
        targetBusinessId: biz._id,
      });
    expect(bizDelReq.status).toBe(201);
    expect(bizDelReq.body.data.dataRequest.status).toBe("awaiting_confirmation");
    const delId = bizDelReq.body.data.dataRequest._id;
    const confirmToken = bizDelReq.body.data.confirmationToken;

    // Wrong confirmation token -> 403
    const badConfirm = await request(app)
      .post(`/api/v1/data-requests/${delId}/confirm`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ confirmationToken: "0".repeat(48) });
    expect(badConfirm.status).toBe(403);

    // Valid owner confirmation executes safe cascade deletion
    const okConfirm = await request(app)
      .post(`/api/v1/data-requests/${delId}/confirm`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ confirmationToken: confirmToken });
    expect(okConfirm.status).toBe(200);
    expect(okConfirm.body.data.status).toBe("completed");
    expect(okConfirm.body.data.summary.facts).toBe(1);

    // Facts for deleted business are removed
    expect(
      await Fact.forTenant(owner.organization._id).countDocuments({
        businessId: biz._id,
      }),
    ).toBe(0);

    // ─── 4) Platform Admin & Break-Glass (Q2) ───
    expect(
      (
        await request(app)
          .get("/api/v1/admin/overview")
          .set("Cookie", owner.cookies)
      ).status,
    ).toBe(403);

    const overview = await request(app)
      .get("/api/v1/admin/overview")
      .set("Cookie", admin.cookies);
    expect(overview.status).toBe(200);
    expect(overview.body.data.organizations.active).toBeGreaterThanOrEqual(3);

    // Break-glass > 60 minutes rejected (400)
    const tooLong = await request(app)
      .post("/api/v1/admin/break-glass")
      .set(csrfHeaders)
      .set("Cookie", admin.cookies)
      .send({
        organizationId: owner.organization._id,
        reason: "Investigating urgent billing discrepancy ticket #404",
        durationMinutes: 90,
      });
    expect(tooLong.status).toBe(400);

    // Valid break-glass (<= 60 min) -> Audit log + Owner notification
    const bgRes = await request(app)
      .post("/api/v1/admin/break-glass")
      .set(csrfHeaders)
      .set("Cookie", admin.cookies)
      .send({
        organizationId: owner.organization._id,
        reason: "Investigating urgent billing discrepancy ticket #404",
        durationMinutes: 30,
      });
    expect(bgRes.status).toBe(201);
    expect(bgRes.body.data.durationMinutes).toBe(30);

    const bgAudit = await ActivityLog.forTenant(owner.organization._id).findOne({
      action: "admin.break_glass",
    });
    expect(bgAudit.actorType).toBe("admin");
    expect(bgAudit.reason).toContain("ticket #404");

    // Organization owner immediately received break_glass notification
    const ownerNotifs = await request(app)
      .get("/api/v1/notifications")
      .set("Cookie", owner.cookies);
    expect(
      ownerNotifs.body.data.notifications.some((n) => n.type === "break_glass"),
    ).toBe(true);
  });
});
