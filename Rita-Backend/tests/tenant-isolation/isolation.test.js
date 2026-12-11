import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../../src/app.js";
import Organization from "../../src/models/modelOrganization.js";
import Membership from "../../src/models/modelMembership.js";
import Invitation from "../../src/models/modelInvitation.js";
import ActivityLog from "../../src/models/modelActivityLog.js";
import { assertSameTenant } from "../../src/services/tenantGuard.js";
import {
  clearDatabase,
  startTestDb,
  stopTestDb,
} from "../setup/mongoSetup.js";
import { csrfHeaders, registerAgent } from "../setup/httpHelper.js";

describe("Tenant Isolation & Security Tests (Database Design §5 / Design Review §5)", () => {
  beforeAll(async () => {
    await startTestDb();
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  describe("Mongoose tenantScopePlugin enforcement", () => {
    it("throws on unscoped queries, missing $match aggregations, and organizationId mutation", async () => {
      const orgA = await registerAgent({
        email: "plugin-a@rita.test",
        organizationName: "Plugin Org A",
      });
      const orgB = await registerAgent({
        email: "plugin-b@rita.test",
        organizationName: "Plugin Org B",
      });

      await expect(Membership.find({})).rejects.toThrow(/TenantScopeViolation/);
      await expect(Membership.countDocuments({})).rejects.toThrow(
        /TenantScopeViolation/,
      );
      await expect(Membership.aggregate([{ $limit: 5 }])).rejects.toThrow(
        /TenantScopeViolation/,
      );

      await expect(
        Membership.updateOne(
          { organizationId: orgA.organization._id },
          { $set: { organizationId: orgB.organization._id } },
        ),
      ).rejects.toThrow(/cannot mutate organizationId/);

      expect(() => Membership.unscoped("")).toThrow(/requires a reason/);

      const unscopedCount = await Membership.unscoped(
        "isolation_test_audit",
      ).countDocuments({});
      expect(unscopedCount).toBe(2);

      const scopedA = await Membership.forTenant(
        orgA.organization._id,
      ).countDocuments({});
      expect(scopedA).toBe(1);
    });
  });

  describe("Cross-tenant HTTP resource access returns 404 (never leaks existence)", () => {
    it("blocks Org A from accessing or modifying Org B members, invitations, and audit logs", async () => {
      const orgA = await registerAgent({
        email: "tenant-a@rita.test",
        organizationName: "Tenant A",
      });
      const orgB = await registerAgent({
        email: "tenant-b@rita.test",
        organizationName: "Tenant B",
      });

      // Create an invitation inside Org B
      const inviteB = await request(app)
        .post("/api/v1/invitations")
        .set(csrfHeaders)
        .set("Cookie", orgB.cookies)
        .send({ email: "invitee@tenant-b.test", role: "analyst" });
      expect(inviteB.status).toBe(201);
      const inviteBId = inviteB.body.data.invitation._id;

      // Get Org B's member ID and activity log ID
      const membersB = await Membership.forTenant(orgB.organization._id).find({});
      const memberBId = String(membersB[0]._id);

      const logsB = await ActivityLog.forTenant(orgB.organization._id).find({});
      const logBId = String(logsB[0]._id);

      // Org A attempting to revoke Org B's invitation -> 404
      const revokeCross = await request(app)
        .delete(`/api/v1/invitations/${inviteBId}`)
        .set(csrfHeaders)
        .set("Cookie", orgA.cookies);
      expect(revokeCross.status).toBe(404);

      // Org A attempting to change role or delete Org B's member -> 404
      const roleCross = await request(app)
        .patch(`/api/v1/members/${memberBId}/role`)
        .set(csrfHeaders)
        .set("Cookie", orgA.cookies)
        .send({ role: "viewer" });
      expect(roleCross.status).toBe(404);

      const deleteCross = await request(app)
        .delete(`/api/v1/members/${memberBId}`)
        .set(csrfHeaders)
        .set("Cookie", orgA.cookies);
      expect(deleteCross.status).toBe(404);

      // Org A attempting to read Org B's activity log -> 404
      const logCross = await request(app)
        .get(`/api/v1/activity-logs/${logBId}`)
        .set("Cookie", orgA.cookies);
      expect(logCross.status).toBe(404);

      // assertSameTenant helper blocks cross-tenant ObjectId reference with 404 (R-02)
      await expect(
        assertSameTenant(Invitation, inviteBId, {
          organizationId: orgA.organization._id,
          label: "Invitation",
        }),
      ).rejects.toMatchObject({ statusCode: 404 });

      await expect(
        assertSameTenant(Invitation, inviteBId, {
          organizationId: orgB.organization._id,
          label: "Invitation",
        }),
      ).resolves.toBeUndefined();
    });

    it("rejects organizationId supplied in request body and blocks suspended organizations", async () => {
      const orgA = await registerAgent({
        email: "body-a@rita.test",
        organizationName: "Body Org A",
      });
      const orgB = await registerAgent({
        email: "body-b@rita.test",
        organizationName: "Body Org B",
      });

      // Sending organizationId in body must be rejected (400)
      const spoofedBody = await request(app)
        .patch("/api/v1/organizations/current")
        .set(csrfHeaders)
        .set("Cookie", orgA.cookies)
        .send({
          name: "Spoofed",
          organizationId: orgB.organization._id,
        });
      expect(spoofedBody.status).toBe(400);

      // Suspended organization blocks access immediately (R-25)
      await Organization.updateOne(
        { _id: orgA.organization._id },
        { $set: { status: "suspended" } },
      );

      const suspendedReq = await request(app)
        .get("/api/v1/organizations/current")
        .set("Cookie", orgA.cookies);
      expect(suspendedReq.status).toBe(403);
    });
  });
});
