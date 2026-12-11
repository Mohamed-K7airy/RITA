import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../../src/app.js";
import User from "../../src/models/modelUser.js";
import Session from "../../src/models/modelSession.js";
import {
  clearDatabase,
  startTestDb,
  stopTestDb,
} from "../setup/mongoSetup.js";
import {
  csrfHeaders,
  extractCookieHeader,
  loginAgent,
  mergeCookies,
  registerAgent,
} from "../setup/httpHelper.js";

describe("Auth & Session Lifecycle Integration Tests", () => {
  beforeAll(async () => {
    await startTestDb();
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  it("registers user + org + owner membership atomically and sets HttpOnly cookies", async () => {
    const { res, cookies } = await registerAgent({
      email: "founder@rita.test",
      password: "Password123",
      fullName: "Nadia Founder",
      organizationName: "Nadia Commerce",
    });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe("success");
    expect(res.body.data.user.email).toBe("founder@rita.test");
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(res.body.data.organization.timezone).toBe("Africa/Cairo");
    expect(res.body.data.organization.weekStartsOn).toBe(6);
    expect(res.body.data.role).toBe("owner");
    expect(res.body.data.permissions).toContain("ownership.transfer");
    expect(cookies).toContain("rita_at=");
    expect(cookies).toContain("rita_rt=");

    const meRes = await request(app)
      .get("/api/v1/auth/me")
      .set("Cookie", cookies);

    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe("founder@rita.test");
    expect(meRes.body.data.activeOrganization.name).toBe("Nadia Commerce");
    expect(meRes.body.data.organizations).toHaveLength(1);
  });

  it("rejects duplicate email, weak password (<8), missing CSRF headers, and NoSQL operator keys", async () => {
    const weak = await registerAgent({
      email: "short@rita.test",
      password: "short",
    });
    expect(weak.res.status).toBe(400);

    const noCsrf = await request(app)
      .post("/api/v1/auth/register")
      .send({
        email: "nocsrf@rita.test",
        password: "Password123",
        fullName: "No Csrf",
        organizationName: "Org",
      });
    expect(noCsrf.status).toBe(403);

    const injection = await request(app)
      .post("/api/v1/auth/login")
      .set(csrfHeaders)
      .send({ email: { $ne: "" }, password: "Password123" });
    expect(injection.status).toBe(400);

    await registerAgent({ email: "dup@rita.test" });
    const dup = await registerAgent({ email: "dup@rita.test" });
    expect(dup.res.status).toBe(409);
  });

  it("enforces unified error message and account lockout after 5 failed logins", async () => {
    await registerAgent({
      email: "lock@rita.test",
      password: "CorrectPassword1",
    });

    const ghost = await loginAgent({
      email: "nobody@rita.test",
      password: "WrongPassword1",
    });
    const wrong = await loginAgent({
      email: "lock@rita.test",
      password: "WrongPassword1",
    });
    expect(ghost.res.status).toBe(401);
    expect(wrong.res.status).toBe(401);
    expect(ghost.res.body.message).toBe(wrong.res.body.message);

    // 4 more failed attempts -> total 5 triggers lockout
    for (let i = 0; i < 4; i++) {
      const attempt = await loginAgent({
        email: "lock@rita.test",
        password: "WrongPassword1",
      });
      expect(attempt.res.status).toBe(401);
    }

    const lockedAttempt = await loginAgent({
      email: "lock@rita.test",
      password: "CorrectPassword1",
    });
    expect(lockedAttempt.res.status).toBe(429);
  });

  it("rotates refresh tokens and revokes entire session family upon reuse detection", async () => {
    const { cookies: initialCookies } = await registerAgent({
      email: "rotate@rita.test",
    });

    // Legitimate refresh rotates rita_rt
    const refresh1 = await request(app)
      .post("/api/v1/auth/refresh")
      .set(csrfHeaders)
      .set("Cookie", initialCookies);

    expect(refresh1.status).toBe(200);
    const rotatedCookies = mergeCookies(initialCookies, refresh1);

    // Rotated session works
    const meOk = await request(app)
      .get("/api/v1/auth/me")
      .set("Cookie", rotatedCookies);
    expect(meOk.status).toBe(200);

    // Attacker replays old refresh token -> reuse detected!
    const replay = await request(app)
      .post("/api/v1/auth/refresh")
      .set(csrfHeaders)
      .set("Cookie", initialCookies);
    expect(replay.status).toBe(401);

    // Entire family is now revoked -> even the legitimate rotated session fails!
    const meRevoked = await request(app)
      .get("/api/v1/auth/me")
      .set("Cookie", rotatedCookies);
    expect(meRevoked.status).toBe(401);
  });

  it("revokes session on logout and revokes other sessions on password change", async () => {
    const reg = await registerAgent({
      email: "sessions@rita.test",
      password: "OldPassword123",
    });
    const secondLogin = await loginAgent({
      email: "sessions@rita.test",
      password: "OldPassword123",
    });

    // Change password from session 1
    const changeRes = await request(app)
      .post("/api/v1/auth/change-password")
      .set(csrfHeaders)
      .set("Cookie", reg.cookies)
      .send({
        currentPassword: "OldPassword123",
        newPassword: "NewPassword456",
      });
    expect(changeRes.status).toBe(200);
    const updatedSession1Cookies = mergeCookies(reg.cookies, changeRes);

    // Session 2 must be revoked immediately
    const s2Me = await request(app)
      .get("/api/v1/auth/me")
      .set("Cookie", secondLogin.cookies);
    expect(s2Me.status).toBe(401);

    // Session 1 still works with refreshed access cookie
    const s1Me = await request(app)
      .get("/api/v1/auth/me")
      .set("Cookie", updatedSession1Cookies);
    expect(s1Me.status).toBe(200);

    // Logout revokes session 1
    const logoutRes = await request(app)
      .post("/api/v1/auth/logout")
      .set(csrfHeaders)
      .set("Cookie", updatedSession1Cookies)
      .send({});
    expect(logoutRes.status).toBe(200);

    const afterLogout = await request(app)
      .get("/api/v1/auth/me")
      .set("Cookie", updatedSession1Cookies);
    expect(afterLogout.status).toBe(401);
  });

  it("updates self profile via /users/me and blocks mass-assignment of sensitive fields", async () => {
    const { cookies } = await registerAgent({ email: "profile@rita.test" });

    const forbidden = await request(app)
      .patch("/api/v1/users/me")
      .set(csrfHeaders)
      .set("Cookie", cookies)
      .send({ fullName: "Updated", platformRole: "platform_admin" });
    expect(forbidden.status).toBe(400);

    const ok = await request(app)
      .patch("/api/v1/users/me")
      .set(csrfHeaders)
      .set("Cookie", cookies)
      .send({ fullName: "Updated Name", preferredLocale: "ar" });
    expect(ok.status).toBe(200);
    expect(ok.body.data.fullName).toBe("Updated Name");
    expect(ok.body.data.preferredLocale).toBe("ar");

    const dbUser = await User.findOne({ email: "profile@rita.test" });
    expect(dbUser.platformRole).toBe("user");
    expect(await Session.countDocuments({ userId: dbUser._id })).toBe(1);
    expect(extractCookieHeader(ok)).toBe("");
  });
});
