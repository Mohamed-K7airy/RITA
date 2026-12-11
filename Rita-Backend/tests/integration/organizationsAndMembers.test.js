import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../../src/app.js";
import ActivityLog from "../../src/models/modelActivityLog.js";
import emailService from "../../src/services/emailService.js";
import {
  clearDatabase,
  startTestDb,
  stopTestDb,
} from "../setup/mongoSetup.js";
import { csrfHeaders, registerAgent } from "../setup/httpHelper.js";

describe("Organizations, Invitations, Memberships & Audit Integration Tests", () => {
  beforeAll(async () => {
    await startTestDb();
  });

  beforeEach(async () => {
    await clearDatabase();
    emailService.clearSentEmails();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  it("runs complete invitation, role management, multi-org switch, ownership transfer, and audit workflow", async () => {
    const owner = await registerAgent({
      email: "owner@alpha.test",
      fullName: "Alpha Owner",
      organizationName: "Alpha Store",
    });

    const teammate = await registerAgent({
      email: "teammate@beta.test",
      fullName: "Beta Analyst",
      organizationName: "Beta Own Org",
    });

    const outsider = await registerAgent({
      email: "outsider@gamma.test",
      fullName: "Gamma User",
      organizationName: "Gamma Org",
    });

    // Owner updates organization timezone & currency
    const orgUpdate = await request(app)
      .patch("/api/v1/organizations/current")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        name: "Alpha Commerce",
        defaultCurrency: "EGP",
        timezone: "Africa/Cairo",
        weekStartsOn: 6,
      });
    expect(orgUpdate.status).toBe(200);
    expect(orgUpdate.body.data.defaultCurrency).toBe("EGP");

    // Owner cannot invite another owner directly
    const badRoleInvite = await request(app)
      .post("/api/v1/invitations")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ email: "teammate@beta.test", role: "owner" });
    expect(badRoleInvite.status).toBe(400);

    // Owner invites teammate as viewer
    const inviteRes = await request(app)
      .post("/api/v1/invitations")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ email: "teammate@beta.test", role: "viewer" });

    expect(inviteRes.status).toBe(201);
    expect(inviteRes.body.data.inviteToken).toBeTruthy();
    expect(inviteRes.body.data.inviteUrl).toContain("token=");
    expect(emailService.getSentEmails()).toHaveLength(1);

    // Duplicate pending invitation -> 409
    const dupInvite = await request(app)
      .post("/api/v1/invitations")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ email: "teammate@beta.test", role: "analyst" });
    expect(dupInvite.status).toBe(409);

    // Outsider cannot accept someone else's invitation -> 403
    const hijackAttempt = await request(app)
      .post("/api/v1/invitations/accept")
      .set(csrfHeaders)
      .set("Cookie", outsider.cookies)
      .send({ token: inviteRes.body.data.inviteToken });
    expect(hijackAttempt.status).toBe(403);

    // Teammate accepts invitation and switches active org to Alpha Commerce
    const acceptRes = await request(app)
      .post("/api/v1/invitations/accept")
      .set(csrfHeaders)
      .set("Cookie", teammate.cookies)
      .send({ token: inviteRes.body.data.inviteToken });
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.organization._id).toBe(owner.organization._id);
    expect(acceptRes.body.data.membership.role).toBe("viewer");

    // Viewer CAN list members (Q2)
    const viewerMembers = await request(app)
      .get("/api/v1/members")
      .set("Cookie", teammate.cookies);
    expect(viewerMembers.status).toBe(200);
    expect(viewerMembers.body.data.members).toHaveLength(2);

    // Viewer CANNOT update organization or read audit logs
    const viewerUpdateOrg = await request(app)
      .patch("/api/v1/organizations/current")
      .set(csrfHeaders)
      .set("Cookie", teammate.cookies)
      .send({ name: "Hacked" });
    expect(viewerUpdateOrg.status).toBe(403);

    const viewerAudit = await request(app)
      .get("/api/v1/activity-logs")
      .set("Cookie", teammate.cookies);
    expect(viewerAudit.status).toBe(403);

    // Owner promotes teammate to admin
    const teammateMembershipId = acceptRes.body.data.membership._id;
    const promoteRes = await request(app)
      .patch(`/api/v1/members/${teammateMembershipId}/role`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ role: "admin" });
    expect(promoteRes.status).toBe(200);
    expect(promoteRes.body.data.role).toBe("admin");

    // Admin CANNOT invite another admin (strict hierarchy)
    const adminInviteAdmin = await request(app)
      .post("/api/v1/invitations")
      .set(csrfHeaders)
      .set("Cookie", teammate.cookies)
      .send({ email: "another@alpha.test", role: "admin" });
    expect(adminInviteAdmin.status).toBe(403);

    // Owner transfers ownership to teammate (single-owner invariant in transaction)
    const transferRes = await request(app)
      .post("/api/v1/organizations/current/transfer-ownership")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ targetUserId: teammate.user._id });
    expect(transferRes.status).toBe(200);
    expect(transferRes.body.data.newOwnerId).toBe(teammate.user._id);

    // Former owner is now admin -> cannot transfer ownership anymore
    const retryTransfer = await request(app)
      .post("/api/v1/organizations/current/transfer-ownership")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ targetUserId: owner.user._id });
    expect(retryTransfer.status).toBe(403);

    // Teammate can switch back to their own Beta Org and back to Alpha Org
    const switchBack = await request(app)
      .post("/api/v1/auth/switch-organization")
      .set(csrfHeaders)
      .set("Cookie", teammate.cookies)
      .send({ organizationId: teammate.organization._id });
    expect(switchBack.status).toBe(200);
    expect(switchBack.body.data.organization._id).toBe(
      teammate.organization._id,
    );

    // Switching to an org without membership returns 404
    const switchDenied = await request(app)
      .post("/api/v1/auth/switch-organization")
      .set(csrfHeaders)
      .set("Cookie", teammate.cookies)
      .send({ organizationId: outsider.organization._id });
    expect(switchDenied.status).toBe(404);

    // Owner/Admin can read audit logs; ActivityLog is strictly append-only
    const logsRes = await request(app)
      .get("/api/v1/activity-logs")
      .set("Cookie", owner.cookies);
    expect(logsRes.status).toBe(200);
    expect(logsRes.body.data.logs.length).toBeGreaterThan(0);

    await expect(
      ActivityLog.forTenant(owner.organization._id).deleteMany({}),
    ).rejects.toThrow(/append-only/);
  });

  it("immediately blocks suspended members from accessing tenant resources (R-25)", async () => {
    const owner = await registerAgent({ email: "boss@suspend.test" });
    const analyst = await registerAgent({ email: "analyst@suspend.test" });

    const invite = await request(app)
      .post("/api/v1/invitations")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ email: "analyst@suspend.test", role: "analyst" });

    const accept = await request(app)
      .post("/api/v1/invitations/accept")
      .set(csrfHeaders)
      .set("Cookie", analyst.cookies)
      .send({ token: invite.body.data.inviteToken });

    const memberId = accept.body.data.membership._id;

    // Suspend member
    const suspendRes = await request(app)
      .patch(`/api/v1/members/${memberId}/status`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ status: "suspended" });
    expect(suspendRes.status).toBe(200);

    // Suspended member is immediately blocked on tenant endpoints
    const blocked = await request(app)
      .get("/api/v1/organizations/current")
      .set("Cookie", analyst.cookies);
    expect(blocked.status).toBe(403);
  });
});
