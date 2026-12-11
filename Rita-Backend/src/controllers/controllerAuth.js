import {
  clearAuthCookies,
  getCookieNames,
  setAuthCookies,
} from "../config/cookies.js";
import asyncWrapper from "../middleware/asyncWrapper.js";
import * as authService from "../services/authService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { send } from "../utils/respond.js";

// ─── Public Auth Handlers ───

const register = asyncWrapper(async (req, res) => {
  const result = await authService.register({
    ...req.body,
    ip: req.ip,
    userAgent: req.get("user-agent"),
  });

  setAuthCookies(res, {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
  });

  await logActivity({
    req,
    organizationId: result.organization._id,
    actorId: result.user._id,
    action: ACTIONS.AUTH_REGISTER,
    resource: { kind: "Organization", id: result.organization._id },
  });

  send(
    res,
    {
      user: result.user,
      organization: result.organization,
      role: result.membership.role,
      permissions: result.permissions,
    },
    201,
    "Account and organization created",
  );
});

const login = asyncWrapper(async (req, res) => {
  try {
    const result = await authService.login({
      ...req.body,
      ip: req.ip,
      userAgent: req.get("user-agent"),
    });

    setAuthCookies(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    });

    await logActivity({
      req,
      organizationId: result.organization?._id || null,
      actorId: result.user._id,
      action: ACTIONS.AUTH_LOGIN,
      resource: { kind: "User", id: result.user._id },
    });

    send(res, {
      user: result.user,
      organization: result.organization,
      role: result.membership?.role || null,
      permissions: result.permissions,
    });
  } catch (err) {
    await logActivity({
      req,
      action: ACTIONS.AUTH_LOGIN_FAILED,
      outcome: "failed",
      changes: { after: { email: req.body?.email } },
    });
    throw err;
  }
});

const refresh = asyncWrapper(async (req, res) => {
  const { refreshToken: cookieName } = getCookieNames();
  const refreshToken = req.cookies?.[cookieName];

  try {
    const result = await authService.refreshSession({
      refreshToken,
      ip: req.ip,
      userAgent: req.get("user-agent"),
    });

    setAuthCookies(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    });

    await logActivity({
      req,
      organizationId: result.organizationId,
      actorId: result.userId,
      action: ACTIONS.AUTH_REFRESH,
      resource: { kind: "Session", id: result.sessionId },
    });

    send(res, { refreshed: true });
  } catch (err) {
    if (err.reuseDetected) {
      clearAuthCookies(res);
      await logActivity({
        req,
        organizationId: err.affectedOrgId,
        actorId: err.affectedUserId,
        action: ACTIONS.AUTH_REFRESH_REUSE,
        outcome: "denied",
      });
    }
    throw err;
  }
});

// ─── Authenticated Session Handlers ───

const logout = asyncWrapper(async (req, res) => {
  await authService.logout({
    sessionId: req.session.id,
    userId: req.currentUser.id,
    allSessions: Boolean(req.body?.allSessions),
  });

  clearAuthCookies(res);

  await logActivity({
    req,
    organizationId: req.session.activeOrganizationId,
    actorId: req.currentUser.id,
    action: ACTIONS.AUTH_LOGOUT,
    resource: { kind: "Session", id: req.session.id },
  });

  send(res, { loggedOut: true });
});

const getMe = asyncWrapper(async (req, res) => {
  const data = await authService.getMe({
    userId: req.currentUser.id,
    activeOrganizationId: req.session.activeOrganizationId,
  });
  send(res, data);
});

const switchOrganization = asyncWrapper(async (req, res) => {
  const data = await authService.switchOrganization({
    sessionId: req.session.id,
    userId: req.currentUser.id,
    organizationId: req.body.organizationId,
  });

  await logActivity({
    req,
    organizationId: data.organization._id,
    actorId: req.currentUser.id,
    action: ACTIONS.AUTH_SWITCH_ORG,
    resource: { kind: "Organization", id: data.organization._id },
  });

  send(res, data);
});

const changePassword = asyncWrapper(async (req, res) => {
  const { accessToken } = await authService.changePassword({
    userId: req.currentUser.id,
    currentPassword: req.body.currentPassword,
    newPassword: req.body.newPassword,
    currentSessionId: req.session.id,
  });

  setAuthCookies(res, { accessToken });

  await logActivity({
    req,
    organizationId: req.session.activeOrganizationId,
    actorId: req.currentUser.id,
    action: ACTIONS.AUTH_PASSWORD_CHANGE,
    resource: { kind: "User", id: req.currentUser.id },
  });

  send(res, { passwordChanged: true });
});

export default {
  register,
  login,
  refresh,
  logout,
  getMe,
  switchOrganization,
  changePassword,
};
