import { getCookieNames } from "../config/cookies.js";
import Session from "../models/modelSession.js";
import User from "../models/modelUser.js";
import { verifyAccessToken } from "../utils/generateJwt.js";
import { fail } from "../utils/fail.js";
import asyncWrapper from "./asyncWrapper.js";

const verifyToken = asyncWrapper(async (req, _res, next) => {
  const { accessToken: cookieName } = getCookieNames();
  const token = req.cookies?.[cookieName];

  if (!token) {
    return next(fail("Authentication required", 401));
  }

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    return next(fail("Invalid or expired authentication token", 401));
  }

  if (!payload?.sub || !payload?.sid) {
    return next(fail("Invalid authentication token payload", 401));
  }

  const session = await Session.findById(payload.sid);
  if (
    !session ||
    session.revokedAt ||
    session.expiresAt <= new Date() ||
    String(session.userId) !== String(payload.sub)
  ) {
    return next(fail("Session has been revoked or expired", 401));
  }

  const user = await User.findById(payload.sub);
  if (!user || user.status !== "active") {
    return next(fail("Account is inactive or unavailable", 401));
  }

  if (
    user.passwordChangedAt &&
    payload.iat &&
    payload.iat * 1000 < user.passwordChangedAt.getTime() - 1000
  ) {
    return next(fail("Session invalidated by password change", 401));
  }

  req.currentUser = {
    id: String(user._id),
    email: user.email,
    fullName: user.fullName,
    preferredLocale: user.preferredLocale,
    platformRole: user.platformRole,
    status: user.status,
  };

  req.session = {
    id: String(session._id),
    userId: String(session.userId),
    activeOrganizationId: session.activeOrganizationId
      ? String(session.activeOrganizationId)
      : null,
    family: session.family,
  };

  return next();
});

export default verifyToken;
