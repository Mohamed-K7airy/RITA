import bcrypt from "bcrypt";
import env from "../config/env.js";
import User from "../models/modelUser.js";
import Organization from "../models/modelOrganization.js";
import Membership from "../models/modelMembership.js";
import Session from "../models/modelSession.js";
import { generateAccessToken } from "../utils/generateJwt.js";
import { generateRandomToken, generateUuid, sha256 } from "../utils/hash.js";
import { ORG_ROLES, getPermissions } from "../utils/userRoles.js";
import { runInTransaction } from "../utils/withTransaction.js";
import { fail } from "../utils/fail.js";
import {
  disconnectSessionSockets,
  disconnectUserSockets,
} from "../sockets/index.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MS_PER_MIN = 60 * 1000;

// ─── Helpers ───

const slugify = (name) => {
  const base = String(name)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return base.length >= 2 ? base : `org-${generateRandomToken(3)}`;
};

const buildUniqueSlug = async (name, session) => {
  const base = slugify(name);
  const exists = await Organization.exists({ slug: base }).session(session);
  if (!exists) return base;
  return `${base.slice(0, 50)}-${generateRandomToken(3)}`;
};

const buildSessionDocs = ({
  userId,
  activeOrganizationId,
  family = generateUuid(),
  ip = "",
  userAgent = "",
}) => {
  const refreshToken = generateRandomToken(32);
  const refreshTokenHash = sha256(refreshToken);
  const expiresAt = new Date(
    Date.now() + env.REFRESH_TOKEN_TTL_DAYS * MS_PER_DAY,
  );

  return {
    refreshToken,
    doc: {
      userId,
      activeOrganizationId: activeOrganizationId || null,
      refreshTokenHash,
      family,
      ip,
      userAgent: String(userAgent || "").slice(0, 500),
      expiresAt,
    },
  };
};

// ─── Auth Operations ───

export const register = async ({
  email,
  password,
  fullName,
  organizationName,
  preferredLocale = "en",
  defaultCurrency = "USD",
  timezone = env.DEFAULT_TIMEZONE,
  weekStartsOn = env.DEFAULT_WEEK_STARTS_ON,
  ip = "",
  userAgent = "",
}) => {
  const normalizedEmail = email.trim().toLowerCase();
  const existing = await User.exists({ email: normalizedEmail });
  if (existing) {
    throw fail("An account with this email already exists", 409);
  }

  const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);

  const result = await runInTransaction(async (session) => {
    const [user] = await User.create(
      [
        {
          email: normalizedEmail,
          passwordHash,
          fullName: fullName.trim(),
          preferredLocale,
          status: "active", // MVP auto-activation while email delivery is deferred (Q7)
        },
      ],
      { session },
    );

    const slug = await buildUniqueSlug(organizationName, session);
    const [organization] = await Organization.create(
      [
        {
          name: organizationName.trim(),
          slug,
          ownerId: user._id,
          defaultCurrency,
          defaultLocale: preferredLocale,
          timezone,
          weekStartsOn,
        },
      ],
      { session },
    );

    const [membership] = await Membership.create(
      [
        {
          organizationId: organization._id,
          userId: user._id,
          role: ORG_ROLES.OWNER,
          status: "active",
        },
      ],
      { session },
    );

    const { refreshToken, doc } = buildSessionDocs({
      userId: user._id,
      activeOrganizationId: organization._id,
      ip,
      userAgent,
    });
    const [createdSession] = await Session.create([doc], { session });

    return {
      user,
      organization,
      membership,
      session: createdSession,
      refreshToken,
    };
  });

  const accessToken = generateAccessToken({
    sub: result.user._id,
    sid: result.session._id,
  });

  return {
    user: result.user.toJSON(),
    organization: result.organization.toJSON(),
    membership: result.membership.toJSON(),
    permissions: getPermissions(result.membership.role),
    accessToken,
    refreshToken: result.refreshToken,
    sessionId: String(result.session._id),
  };
};

export const login = async ({ email, password, ip = "", userAgent = "" }) => {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select(
    "+passwordHash",
  );

  // Unified message prevents user enumeration
  if (!user) {
    throw fail("Invalid email or password", 401);
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw fail(
      "Account temporarily locked due to too many failed login attempts",
      429,
    );
  }

  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) {
    const failedCount = (user.failedLoginCount || 0) + 1;
    const update = { failedLoginCount: failedCount };
    if (failedCount >= env.LOGIN_MAX_ATTEMPTS) {
      update.lockedUntil = new Date(
        Date.now() + env.LOGIN_LOCKOUT_MINUTES * MS_PER_MIN,
      );
    }
    await User.updateOne({ _id: user._id }, { $set: update });
    throw fail("Invalid email or password", 401);
  }

  // Check status AFTER password verification to avoid leaking account state
  if (user.status !== "active") {
    throw fail("Account is inactive or deactivated", 403);
  }

  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        failedLoginCount: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
      },
    },
  );

  const memberships = await Membership.unscoped("auth_login_lookup")
    .find({ userId: user._id, status: "active" })
    .sort({ joinedAt: 1 });

  let activeOrg = null;
  let activeMembership = null;

  if (memberships.length > 0) {
    const orgIds = memberships.map((m) => m.organizationId);
    const activeOrgs = await Organization.find({
      _id: { $in: orgIds },
      status: "active",
    });
    const orgMap = new Map(activeOrgs.map((o) => [String(o._id), o]));
    for (const m of memberships) {
      const org = orgMap.get(String(m.organizationId));
      if (org) {
        activeOrg = org;
        activeMembership = m;
        break;
      }
    }
  }

  const { refreshToken, doc } = buildSessionDocs({
    userId: user._id,
    activeOrganizationId: activeOrg?._id || null,
    ip,
    userAgent,
  });
  const createdSession = await Session.create(doc);
  const accessToken = generateAccessToken({
    sub: user._id,
    sid: createdSession._id,
  });

  return {
    user: user.toJSON(),
    organization: activeOrg ? activeOrg.toJSON() : null,
    membership: activeMembership ? activeMembership.toJSON() : null,
    permissions: activeMembership ? getPermissions(activeMembership.role) : [],
    accessToken,
    refreshToken,
    sessionId: String(createdSession._id),
  };
};

export const refreshSession = async ({ refreshToken, ip = "", userAgent = "" }) => {
  if (!refreshToken) {
    throw fail("Refresh token is required", 401);
  }

  const tokenHash = sha256(refreshToken);
  const existingSession = await Session.findOne({
    refreshTokenHash: tokenHash,
  }).select("+refreshTokenHash");

  if (!existingSession) {
    throw fail("Invalid refresh token", 401);
  }

  // Refresh token reuse detection: revoke entire token family immediately
  if (existingSession.revokedAt) {
    const familySessions = await Session.find({
      family: existingSession.family,
      revokedAt: null,
    });
    await Session.updateMany(
      { family: existingSession.family, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: "token_reuse_detected" } },
    );
    await Promise.all(
      familySessions.map((s) => disconnectSessionSockets(s._id)),
    );
    const err = fail(
      "Refresh token reuse detected. Please log in again.",
      401,
    );
    err.reuseDetected = true;
    err.affectedUserId = String(existingSession.userId);
    err.affectedOrgId = existingSession.activeOrganizationId
      ? String(existingSession.activeOrganizationId)
      : null;
    throw err;
  }

  if (existingSession.expiresAt <= new Date()) {
    throw fail("Refresh token has expired", 401);
  }

  const user = await User.findById(existingSession.userId);
  if (!user || user.status !== "active") {
    throw fail("Account is inactive or unavailable", 401);
  }

  const rotated = await runInTransaction(async (session) => {
    const { refreshToken: nextRefreshToken, doc } = buildSessionDocs({
      userId: existingSession.userId,
      activeOrganizationId: existingSession.activeOrganizationId,
      family: existingSession.family,
      ip,
      userAgent,
    });

    const [nextSession] = await Session.create([doc], { session });

    const updateRes = await Session.updateOne(
      { _id: existingSession._id, revokedAt: null },
      {
        $set: {
          revokedAt: new Date(),
          revokedReason: "rotated",
          replacedBySessionId: nextSession._id,
        },
      },
      { session },
    );

    if (updateRes.modifiedCount !== 1) {
      throw fail("Session already rotated", 401);
    }

    return { nextSession, nextRefreshToken };
  });

  const accessToken = generateAccessToken({
    sub: user._id,
    sid: rotated.nextSession._id,
  });

  return {
    accessToken,
    refreshToken: rotated.nextRefreshToken,
    sessionId: String(rotated.nextSession._id),
    userId: String(user._id),
    organizationId: rotated.nextSession.activeOrganizationId
      ? String(rotated.nextSession.activeOrganizationId)
      : null,
  };
};

export const logout = async ({ sessionId, userId, allSessions = false }) => {
  const now = new Date();
  if (allSessions) {
    await Session.updateMany(
      { userId, revokedAt: null },
      { $set: { revokedAt: now, revokedReason: "logout_all" } },
    );
    await disconnectUserSockets(userId);
  } else if (sessionId) {
    await Session.updateOne(
      { _id: sessionId, userId, revokedAt: null },
      { $set: { revokedAt: now, revokedReason: "logout" } },
    );
    await disconnectSessionSockets(sessionId);
  }
};

export const switchOrganization = async ({
  sessionId,
  userId,
  organizationId,
}) => {
  const [organization, membership] = await Promise.all([
    Organization.findById(organizationId),
    Membership.forTenant(organizationId).findOne({
      userId,
      status: "active",
    }),
  ]);

  if (!organization || organization.status !== "active" || !membership) {
    throw fail("Organization not found or access denied", 404);
  }

  await Session.updateOne(
    { _id: sessionId, userId, revokedAt: null },
    { $set: { activeOrganizationId: organization._id } },
  );

  // Force socket reconnect so room membership matches the new active organization
  await disconnectSessionSockets(sessionId);

  return {
    organization: organization.toJSON(),
    membership: membership.toJSON(),
    permissions: getPermissions(membership.role),
  };
};

export const getMe = async ({ userId, activeOrganizationId }) => {
  const [user, memberships] = await Promise.all([
    User.findById(userId),
    Membership.unscoped("auth_me_memberships")
      .find({ userId, status: "active" })
      .sort({ joinedAt: 1 }),
  ]);

  if (!user) {
    throw fail("User not found", 404);
  }

  const orgIds = memberships.map((m) => m.organizationId);
  const organizations = await Organization.find({
    _id: { $in: orgIds },
    status: "active",
  });
  const orgMap = new Map(organizations.map((o) => [String(o._id), o]));

  const accessibleOrgs = memberships
    .filter((m) => orgMap.has(String(m.organizationId)))
    .map((m) => {
      const org = orgMap.get(String(m.organizationId));
      return {
        organizationId: String(org._id),
        name: org.name,
        slug: org.slug,
        defaultCurrency: org.defaultCurrency,
        defaultLocale: org.defaultLocale,
        timezone: org.timezone,
        weekStartsOn: org.weekStartsOn,
        role: m.role,
      };
    });

  const activeMembership = activeOrganizationId
    ? memberships.find(
        (m) =>
          String(m.organizationId) === String(activeOrganizationId) &&
          orgMap.has(String(m.organizationId)),
      )
    : null;

  const activeOrganization = activeMembership
    ? orgMap.get(String(activeMembership.organizationId)).toJSON()
    : null;

  return {
    user: user.toJSON(),
    activeOrganization,
    role: activeMembership ? activeMembership.role : null,
    permissions: activeMembership ? getPermissions(activeMembership.role) : [],
    organizations: accessibleOrgs,
  };
};

export const changePassword = async ({
  userId,
  currentPassword,
  newPassword,
  currentSessionId,
}) => {
  const user = await User.findById(userId).select("+passwordHash");
  if (!user) {
    throw fail("User not found", 404);
  }

  const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!isMatch) {
    throw fail("Current password is incorrect", 400);
  }

  const newHash = await bcrypt.hash(newPassword, env.BCRYPT_ROUNDS);
  const now = new Date();

  const otherSessions = await Session.find({
    userId,
    _id: { $ne: currentSessionId },
    revokedAt: null,
  });

  await Promise.all([
    User.updateOne(
      { _id: userId },
      { $set: { passwordHash: newHash, passwordChangedAt: now } },
    ),
    Session.updateMany(
      { userId, _id: { $ne: currentSessionId }, revokedAt: null },
      { $set: { revokedAt: now, revokedReason: "password_changed" } },
    ),
  ]);

  await Promise.all(otherSessions.map((s) => disconnectSessionSockets(s._id)));

  // Issue a fresh access token so the current session's iat is after passwordChangedAt
  const accessToken = generateAccessToken({
    sub: user._id,
    sid: currentSessionId,
  });

  return { accessToken };
};
