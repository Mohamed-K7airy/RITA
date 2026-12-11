import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../../src/app.js";
import User from "../../src/models/modelUser.js";
import Computation from "../../src/models/modelComputation.js";
import ActivityLog from "../../src/models/modelActivityLog.js";
import storageService from "../../src/services/integrations/storageService.js";
import {
  clearDatabase,
  startTestDb,
  stopTestDb,
} from "../setup/mongoSetup.js";
import { csrfHeaders, registerAgent } from "../setup/httpHelper.js";

describe("Phase 8 Integration Tests: Action Plans, Check-ins, Decisions, Reports, Review Queue & Notifications", () => {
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

  it("manages 3-step ActionPlans with atomic supersede, weekly CheckIns, DecisionLogs, Reports, ShareLinks, ReviewQueue & Notifications", async () => {
    const owner = await registerAgent({ email: "p8-owner@rita.test" });
    const analyst = await registerAgent({ email: "p8-analyst@rita.test" });
    const reviewer = await registerAgent({ email: "p8-reviewer@rita.test" });
    const orgB = await registerAgent({ email: "p8-orgb@rita.test" });

    // Promote reviewer platformRole
    await User.updateOne(
      { _id: reviewer.user._id },
      { $set: { platformRole: "reviewer" } },
    );

    // Invite analyst into Owner's org
    const inv = await request(app)
      .post("/api/v1/invitations")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ email: "p8-analyst@rita.test", role: "analyst" });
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
        .send({ name: "Growth Store", niche: "ecommerce", baseCurrency: "EGP" })
    ).body.data;

    // Seed verified engine computation
    const compRes = await request(app)
      .post(`/api/v1/businesses/${biz._id}/computations/engine`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        model: "unit_economics_scenarios",
        inputs: {
          avgOrderValue: "500.00",
          cogsPerOrder: "200.00",
          shippingCostPerOrder: "50.00",
          returnRate: "0.20",
          cac: "40.00",
          monthlyOrders: "1000",
          monthlyFixedCosts: "50000.00",
        },
      });
    const compId = compRes.body.data.computation._id;

    // 1) ActionPlan: reject > 3 steps
    const tooManySteps = await request(app)
      .post(`/api/v1/businesses/${biz._id}/plans`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        steps: [1, 2, 3, 4].map((n) => ({
          stepId: `s${n}`,
          order: Math.min(n, 3),
          title: { en: `Step ${n}` },
        })),
      });
    expect(tooManySteps.status).toBe(400);

    // Create v1 active plan with pinned playbookVersion (R-08)
    const plan1 = (
      await request(app)
        .post(`/api/v1/businesses/${biz._id}/plans`)
        .set(csrfHeaders)
        .set("Cookie", owner.cookies)
        .send({
          activate: true,
          sourceComputationIds: [compId],
          steps: [
            {
              stepId: "s1",
              order: 1,
              title: { en: "Enable COD WhatsApp", ar: "تفعيل تأكيد واتساب" },
              playbookId: "cod-whatsapp-confirmation",
              playbookVersion: 1,
              successMetricKey: "return_rate",
              baselineValue: "0.20",
              targetValue: "0.12",
            },
          ],
        })
    ).body.data;
    expect(plan1.status).toBe("active");
    expect(plan1.version).toBe(1);

    // Create v2 active plan -> v1 must be atomically superseded (R-14)
    const plan2 = (
      await request(app)
        .post(`/api/v1/businesses/${biz._id}/plans`)
        .set(csrfHeaders)
        .set("Cookie", owner.cookies)
        .send({
          activate: true,
          steps: [
            {
              stepId: "s1",
              order: 1,
              title: { en: "Rebalance Meta Spend" },
            },
          ],
        })
    ).body.data;
    expect(plan2.status).toBe("active");
    expect(plan2.version).toBe(2);

    const refetchedPlan1 = (
      await request(app)
        .get(`/api/v1/businesses/${biz._id}/plans/${plan1._id}`)
        .set("Cookie", owner.cookies)
    ).body.data;
    expect(refetchedPlan1.status).toBe("superseded");

    // 2) Check-in normalized to org weekStart (Saturday Africa/Cairo) + duplicate week -> 409
    const checkIn1 = await request(app)
      .post(`/api/v1/businesses/${biz._id}/check-ins`)
      .set(csrfHeaders)
      .set("Cookie", analyst.cookies)
      .send({
        planId: plan2._id,
        forDate: "2026-06-08T12:00:00Z", // Monday in week starting Saturday 2026-06-06
        reportedMetrics: [
          { factKey: "return_rate", actual: "0.15", expected: "0.12", unit: "ratio" },
        ],
        stepUpdates: [{ stepId: "s1", status: "in_progress" }],
        notes: "Good progress",
      });
    expect(checkIn1.status).toBe(201);

    // Another check-in on Wednesday of the SAME week -> 409 conflict
    const checkInDup = await request(app)
      .post(`/api/v1/businesses/${biz._id}/check-ins`)
      .set(csrfHeaders)
      .set("Cookie", analyst.cookies)
      .send({
        planId: plan2._id,
        forDate: "2026-06-10T12:00:00Z",
        reportedMetrics: [{ factKey: "return_rate", actual: "0.14", unit: "ratio" }],
      });
    expect(checkInDup.status).toBe(409);

    // 3) DecisionLog: analyst can create, cannot delete (403); owner can delete (200)
    const dec = (
      await request(app)
        .post(`/api/v1/businesses/${biz._id}/decisions`)
        .set(csrfHeaders)
        .set("Cookie", analyst.cookies)
        .send({
          title: "Shift 20% budget to retargeting",
          decision: "Reallocate 2000 EGP/mo from cold to retargeting",
          linkedComputationId: compId,
        })
    ).body.data;
    expect(
      (
        await request(app)
          .delete(`/api/v1/businesses/${biz._id}/decisions/${dec._id}`)
          .set(csrfHeaders)
          .set("Cookie", analyst.cookies)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .delete(`/api/v1/businesses/${biz._id}/decisions/${dec._id}`)
          .set(csrfHeaders)
          .set("Cookie", owner.cookies)
      ).status,
    ).toBe(200);

    // 4) Reports: Zero-Hallucination gate blocks failed computation (422)
    const failedComp = await Computation.forTenant(owner.organization._id).create({
      businessId: biz._id,
      kind: "optimization",
      model: "budget_allocation",
      modelVersion: "1.0.0",
      inputSnapshot: {},
      inputHash: "failed-hash",
      status: "failed",
      solverStatus: "ERROR",
    });

    const blockedExport = await request(app)
      .post(`/api/v1/businesses/${biz._id}/reports`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        format: "docx",
        locale: "ar",
        includedComputationIds: [String(failedComp._id)],
      });
    expect(blockedExport.status).toBe(422);

    // Export valid bilingual DOCX report + enqueue human review
    const reportRes = await request(app)
      .post(`/api/v1/businesses/${biz._id}/reports`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        format: "docx",
        locale: "ar",
        includedComputationIds: [compId],
        includedPlanId: plan2._id,
        requireReview: true,
      });
    expect(reportRes.status).toBe(201);
    const reportId = reportRes.body.data.report._id;
    expect(reportRes.body.data.report.trustSummary.unverified).toBe(0);

    // Q2 RBAC: analyst CANNOT share external report link (403); owner CAN (201)
    expect(
      (
        await request(app)
          .post(`/api/v1/businesses/${biz._id}/reports/${reportId}/share`)
          .set(csrfHeaders)
          .set("Cookie", analyst.cookies)
          .send({ expiresInDays: 7 })
      ).status,
    ).toBe(403);

    const shareRes = await request(app)
      .post(`/api/v1/businesses/${biz._id}/reports/${reportId}/share`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ expiresInDays: 7 });
    expect(shareRes.status).toBe(201);
    const shareToken = shareRes.body.data.shareToken;

    // Public shared link resolves without auth cookies (R-01)
    const publicAccess = await request(app).get(
      `/api/v1/shared/reports/${shareToken}`,
    );
    expect(publicAccess.status).toBe(200);
    expect(publicAccess.body.data.signedUrl).toContain("sig=");

    // 5) Review Queue: regular user gets 403; platform reviewer sees item, gets file, resolves with audit reason
    expect(
      (
        await request(app)
          .get("/api/v1/admin/review-queue")
          .set("Cookie", owner.cookies)
      ).status,
    ).toBe(403);

    const queueRes = await request(app)
      .get("/api/v1/admin/review-queue")
      .set("Cookie", reviewer.cookies);
    expect(queueRes.status).toBe(200);
    expect(queueRes.body.data.items).toHaveLength(1);
    const queueId = queueRes.body.data.items[0]._id;

    const fileInspect = await request(app)
      .get(`/api/v1/admin/review-queue/${queueId}/file`)
      .set("Cookie", reviewer.cookies);
    expect(fileInspect.status).toBe(200);
    expect(fileInspect.body.data.signedUrl).toContain("sig=");

    const resolveRes = await request(app)
      .post(`/api/v1/admin/review-queue/${queueId}/resolve`)
      .set(csrfHeaders)
      .set("Cookie", reviewer.cookies)
      .send({
        decision: "approved",
        notes: "Numbers verified against snapshot",
        reason: "Scheduled quality review of founding package report",
      });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.data.status).toBe("approved");

    const adminAudit = await ActivityLog.forTenant(owner.organization._id).findOne({
      action: "review.resolve",
    });
    expect(adminAudit.actorType).toBe("admin");
    expect(adminAudit.reason).toContain("Scheduled quality review");

    // 6) Notifications (R-15): owner sees report_ready notification in own org; Org B sees none
    const notifA = await request(app)
      .get("/api/v1/notifications")
      .set("Cookie", owner.cookies);
    expect(notifA.status).toBe(200);
    expect(notifA.body.data.notifications).toHaveLength(1);
    expect(notifA.body.data.notifications[0].type).toBe("report_ready");

    const notifB = await request(app)
      .get("/api/v1/notifications")
      .set("Cookie", orgB.cookies);
    expect(notifB.status).toBe(200);
    expect(notifB.body.data.notifications).toHaveLength(0);

    // Deleting report revokes share link immediately
    const delReport = await request(app)
      .delete(`/api/v1/businesses/${biz._id}/reports/${reportId}`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies);
    expect(delReport.status).toBe(200);

    const revokedAccess = await request(app).get(
      `/api/v1/shared/reports/${shareToken}`,
    );
    expect(revokedAccess.status).toBe(404);
  });
});
