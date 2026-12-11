import { describe, expect, it } from "vitest";
import AppError from "../../src/utils/AppError.js";
import httpStatusText from "../../src/utils/httpStatusText.js";
import { parseEnv } from "../../src/config/env.js";
import { hasUnsafeKey } from "../../src/middleware/sanitize.js";
import csrfGuard from "../../src/middleware/csrfGuard.js";
import {
  Decimal,
  round2,
  toDecimal,
  toDecimal128,
  fromDecimal128,
} from "../../src/utils/money.js";
import { canonicalJson } from "../../src/utils/canonicalJson.js";
import {
  ORG_ROLES,
  PERMISSIONS as P,
  canManageRole,
  hasPermission,
} from "../../src/utils/userRoles.js";
import { getWeekStart, isValidTimezone } from "../../src/utils/timezone.js";

describe("Foundation Unit Tests", () => {
  describe("AppError (non-singleton fix)", () => {
    it("creates independent error instances for concurrent requests", () => {
      const err1 = AppError.create("First error", 400, httpStatusText.ERROR);
      const err2 = AppError.create("Second error", 404, httpStatusText.FAIL);

      expect(err1).not.toBe(err2);
      expect(err1.message).toBe("First error");
      expect(err1.statusCode).toBe(400);
      expect(err2.message).toBe("Second error");
      expect(err2.statusCode).toBe(404);
      expect(err1).toBeInstanceOf(Error);
      expect(err1.isOperational).toBe(true);
    });
  });

  describe("env validation", () => {
    it("rejects short JWT_ACCESS_SECRET", () => {
      expect(() =>
        parseEnv({
          MONGO_URL: "mongodb://localhost:27017/test",
          JWT_ACCESS_SECRET: "too-short",
        }),
      ).toThrow(/Invalid environment configuration/);
    });

    it("parses valid env with Africa/Cairo and weekStartsOn=6 defaults", () => {
      const parsed = parseEnv({
        MONGO_URL: "mongodb://localhost:27017/test",
        JWT_ACCESS_SECRET: "a".repeat(32),
      });
      expect(parsed.DEFAULT_TIMEZONE).toBe("Africa/Cairo");
      expect(parsed.DEFAULT_WEEK_STARTS_ON).toBe(6);
      expect(parsed.RETENTION_AUDIT_DAYS).toBe(365);
    });
  });

  describe("sanitize (Express 5 safe)", () => {
    it("flags MongoDB operator keys, dotted keys, and prototype pollution", () => {
      expect(hasUnsafeKey({ $ne: null })).toBe(true);
      expect(hasUnsafeKey({ nested: { "a.b": 1 } })).toBe(true);
      expect(hasUnsafeKey([{ $gt: 0 }])).toBe(true);
      expect(hasUnsafeKey(JSON.parse('{"__proto__": {"admin": true}}'))).toBe(
        true,
      );
      expect(hasUnsafeKey({ email: "user@example.com", name: "Rita" })).toBe(
        false,
      );
    });
  });

  describe("csrfGuard", () => {
    const runGuard = ({ method = "POST", path = "/api/v1/auth/login", headers = {} }) =>
      new Promise((resolve) => {
        const req = {
          method,
          path,
          get: (name) => headers[name.toLowerCase()],
        };
        csrfGuard(req, {}, (err) => resolve(err || null));
      });

    it("allows safe GET requests without Origin", async () => {
      const err = await runGuard({ method: "GET" });
      expect(err).toBeNull();
    });

    it("blocks POST without Origin or X-Rita-Client", async () => {
      const noOrigin = await runGuard({ method: "POST", headers: {} });
      expect(noOrigin?.statusCode).toBe(403);

      const badOrigin = await runGuard({
        method: "POST",
        headers: { origin: "https://evil.example.com", "x-rita-client": "web" },
      });
      expect(badOrigin?.statusCode).toBe(403);

      const missingClient = await runGuard({
        method: "POST",
        headers: { origin: "http://localhost:3000" },
      });
      expect(missingClient?.statusCode).toBe(403);
    });

    it("allows valid Origin + X-Rita-Client and exempts webhooks/internal", async () => {
      const ok = await runGuard({
        method: "POST",
        headers: { origin: "http://localhost:3000", "x-rita-client": "web" },
      });
      expect(ok).toBeNull();

      const webhook = await runGuard({
        method: "POST",
        path: "/api/v1/webhooks/payments",
      });
      expect(webhook).toBeNull();
    });
  });

  describe("money & canonicalJson", () => {
    it("avoids floating point inaccuracy using decimal.js", () => {
      const sum = toDecimal("0.1").plus(toDecimal("0.2"));
      expect(sum.toString()).toBe("0.3");
      expect(round2("123.455")).toBe("123.46");
      const d128 = toDecimal128("99999.95");
      expect(fromDecimal128(d128)).toBe("99999.95");
      expect(new Decimal("100").div("4").toString()).toBe("25");
    });

    it("serializes objects deterministically regardless of key insertion order", () => {
      const a = canonicalJson({ b: 2, a: { z: 1, y: 2 } });
      const b = canonicalJson({ a: { y: 2, z: 1 }, b: 2 });
      expect(a).toBe(b);
    });
  });

  describe("RBAC permissions & hierarchy (Q2)", () => {
    it("enforces approved Q2 permissions accurately", () => {
      expect(hasPermission(ORG_ROLES.VIEWER, P.CONVERSATION_READ)).toBe(true);
      expect(hasPermission(ORG_ROLES.VIEWER, P.MEMBERS_READ)).toBe(true);
      expect(hasPermission(ORG_ROLES.VIEWER, P.PROFILE_WRITE)).toBe(false);

      expect(hasPermission(ORG_ROLES.ANALYST, P.REPORT_SHARE)).toBe(false);
      expect(hasPermission(ORG_ROLES.ADMIN, P.REPORT_SHARE)).toBe(true);

      expect(hasPermission(ORG_ROLES.ADMIN, P.BUSINESS_DELETE)).toBe(false);
      expect(hasPermission(ORG_ROLES.OWNER, P.BUSINESS_DELETE)).toBe(true);
      expect(hasPermission(ORG_ROLES.OWNER, P.OWNERSHIP_TRANSFER)).toBe(true);
      expect(hasPermission(ORG_ROLES.ADMIN, P.OWNERSHIP_TRANSFER)).toBe(false);
    });

    it("enforces strict management hierarchy (actor > target)", () => {
      expect(canManageRole(ORG_ROLES.OWNER, ORG_ROLES.ADMIN)).toBe(true);
      expect(canManageRole(ORG_ROLES.ADMIN, ORG_ROLES.ANALYST)).toBe(true);
      expect(canManageRole(ORG_ROLES.ADMIN, ORG_ROLES.ADMIN)).toBe(false);
      expect(canManageRole(ORG_ROLES.ADMIN, ORG_ROLES.OWNER)).toBe(false);
      expect(canManageRole(ORG_ROLES.ANALYST, ORG_ROLES.VIEWER)).toBe(true);
    });
  });

  describe("timezone helpers (Q9)", () => {
    it("validates IANA timezones and computes Saturday week start", () => {
      expect(isValidTimezone("Africa/Cairo")).toBe(true);
      expect(isValidTimezone("Asia/Riyadh")).toBe(true);
      expect(isValidTimezone("Not/A_Zone")).toBe(false);

      // Wednesday 2026-06-10 in Cairo -> week starting Saturday 2026-06-06
      const weekStart = getWeekStart(
        new Date("2026-06-10T12:00:00Z"),
        "Africa/Cairo",
        6,
      );
      expect(weekStart.toISOString().startsWith("2026-06-05T21:00:00") || weekStart.toISOString().startsWith("2026-06-05T22:00:00")).toBe(true);
    });
  });
});
