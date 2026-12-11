import { getCookieNames } from "../config/cookies.js";
import Session from "../models/modelSession.js";
import User from "../models/modelUser.js";
import Organization from "../models/modelOrganization.js";
import Membership from "../models/modelMembership.js";
import { verifyAccessToken } from "../utils/generateJwt.js";

export const parseCookies = (header = "") =>
  Object.fromEntries(
    String(header)
      .split(";")
      .map((c) => c.trim())
      .filter(Boolean)
      .map((c) => {
        const idx = c.indexOf("=");
        if (idx === -1) return [c, ""];
        const key = c.slice(0, idx).trim();
        const val = c.slice(idx + 1).trim();
        try {
          return [key, decodeURIComponent(val)];
        } catch {
          return [key, val];
        }
      })
      .filter(([k]) => k),
  );

export const socketAuthMiddleware = async (socket, next) => {
  try {
    const cookies = parseCookies(socket.handshake.headers?.cookie);
    const { accessToken: cookieName } = getCookieNames();
    const token = cookies[cookieName];

    if (!token) {
      return next(new Error("unauthorized"));
    }

    const payload = verifyAccessToken(token);
    if (!payload?.sub || !payload?.sid) {
      return next(new Error("unauthorized"));
    }

    const session = await Session.findById(payload.sid);
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      String(session.userId) !== String(payload.sub)
    ) {
      return next(new Error("unauthorized"));
    }

    const user = await User.findById(payload.sub);
    if (!user || user.status !== "active") {
      return next(new Error("unauthorized"));
    }

    if (
      user.passwordChangedAt &&
      payload.iat &&
      payload.iat * 1000 < user.passwordChangedAt.getTime() - 1000
    ) {
      return next(new Error("unauthorized"));
    }

    let organizationId = null;
    let role = null;

    if (session.activeOrganizationId) {
      const [org, membership] = await Promise.all([
        Organization.findById(session.activeOrganizationId),
        Membership.forTenant(session.activeOrganizationId).findOne({
          userId: user._id,
        }),
      ]);

      if (org && org.status === "active" && membership && membership.status === "active") {
        organizationId = String(org._id);
        role = membership.role;
      }
    }

    // socket.data is built strictly from server-verified state
    socket.data = {
      userId: String(user._id),
      sessionId: String(session._id),
      organizationId,
      role,
    };

    return next();
  } catch {
    return next(new Error("unauthorized"));
  }
};

export default socketAuthMiddleware;
