import request from "supertest";
import app from "../../src/app.js";

export const ALLOWED_ORIGIN = "http://localhost:3000";

export const csrfHeaders = {
  Origin: ALLOWED_ORIGIN,
  "X-Rita-Client": "web",
};

export const extractCookieHeader = (res) => {
  const raw = res.headers["set-cookie"] || [];
  return raw.map((c) => c.split(";")[0]).join("; ");
};

export const mergeCookies = (existingHeader, res) => {
  const map = new Map();
  if (existingHeader) {
    for (const part of existingHeader.split(";")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const idx = trimmed.indexOf("=");
      if (idx !== -1) map.set(trimmed.slice(0, idx), trimmed.slice(idx + 1));
    }
  }
  for (const raw of res.headers["set-cookie"] || []) {
    const pair = raw.split(";")[0];
    const idx = pair.indexOf("=");
    if (idx !== -1) map.set(pair.slice(0, idx), pair.slice(idx + 1));
  }
  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
};

export const registerAgent = async ({
  email,
  password = "Password123",
  fullName = "Test User",
  organizationName = "Test Org",
}) => {
  const res = await request(app)
    .post("/api/v1/auth/register")
    .set(csrfHeaders)
    .send({ email, password, fullName, organizationName });

  return {
    res,
    cookies: extractCookieHeader(res),
    user: res.body?.data?.user,
    organization: res.body?.data?.organization,
  };
};

export const loginAgent = async ({ email, password = "Password123" }) => {
  const res = await request(app)
    .post("/api/v1/auth/login")
    .set(csrfHeaders)
    .send({ email, password });

  return {
    res,
    cookies: extractCookieHeader(res),
    user: res.body?.data?.user,
    organization: res.body?.data?.organization,
  };
};
