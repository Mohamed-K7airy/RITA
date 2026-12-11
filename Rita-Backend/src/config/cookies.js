import env, { isProd } from "./env.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const getCookieNames = () => ({
  accessToken: isProd() ? "__Host-rita_at" : "rita_at",
  refreshToken: isProd() ? "__Secure-rita_rt" : "rita_rt",
});

const parseDurationMs = (str) => {
  const match = /^(\d+)([smhd])$/.exec(String(str).trim());
  if (!match) return 15 * 60 * 1000;
  const amount = Number(match[1]);
  const unit = match[2];
  const multipliers = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: MS_PER_DAY,
  };
  return amount * multipliers[unit];
};

export const getAccessCookieOptions = () => ({
  httpOnly: true,
  secure: isProd(),
  sameSite: "lax",
  path: "/",
  maxAge: parseDurationMs(env.JWT_ACCESS_EXPIRES_IN),
});

export const getRefreshCookieOptions = () => ({
  httpOnly: true,
  secure: isProd(),
  sameSite: "lax",
  path: "/api/v1/auth",
  maxAge: env.REFRESH_TOKEN_TTL_DAYS * MS_PER_DAY,
});

export const setAuthCookies = (res, { accessToken, refreshToken }) => {
  const names = getCookieNames();
  if (accessToken) {
    res.cookie(names.accessToken, accessToken, getAccessCookieOptions());
  }
  if (refreshToken) {
    res.cookie(names.refreshToken, refreshToken, getRefreshCookieOptions());
  }
};

export const clearAuthCookies = (res) => {
  const names = getCookieNames();
  const accessOpts = getAccessCookieOptions();
  const refreshOpts = getRefreshCookieOptions();

  res.clearCookie(names.accessToken, {
    httpOnly: accessOpts.httpOnly,
    secure: accessOpts.secure,
    sameSite: accessOpts.sameSite,
    path: accessOpts.path,
  });
  res.clearCookie(names.refreshToken, {
    httpOnly: refreshOpts.httpOnly,
    secure: refreshOpts.secure,
    sameSite: refreshOpts.sameSite,
    path: refreshOpts.path,
  });
};
