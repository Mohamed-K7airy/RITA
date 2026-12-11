import rateLimit from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import env, { isTest } from "../config/env.js";
import { getRedisClient } from "../config/redis.js";
import httpStatusText from "../utils/httpStatusText.js";

const buildStore = (prefix) => {
  const client = getRedisClient();
  if (!client) return undefined;
  return new RedisStore({
    prefix: `rl:${prefix}:`,
    sendCommand: (...args) => client.call(...args),
  });
};

const createLimiter = ({
  prefix,
  windowMs,
  max,
  message,
  keyGenerator,
  skipInTest = true,
}) =>
  rateLimit({
    windowMs,
    max,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    store: buildStore(prefix),
    keyGenerator,
    skip: () => skipInTest && isTest(),
    message: {
      status: httpStatusText.ERROR,
      message,
    },
  });

export const createLoginLimiter = (options = {}) =>
  createLimiter({
    prefix: "login",
    windowMs: 15 * 60 * 1000,
    max: 15,
    message: "Too many login attempts, please try again later",
    keyGenerator: (req) => {
      const email =
        typeof req.body?.email === "string"
          ? req.body.email.trim().toLowerCase()
          : "";
      return `${req.ip}:${email}`;
    },
    ...options,
  });

export const loginLimiter = createLoginLimiter();

export const authLimiter = createLimiter({
  prefix: "auth",
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: "Too many authentication requests, please try again later",
});

export const apiLimiter = createLimiter({
  prefix: "api",
  windowMs: 60 * 1000,
  max: env.NODE_ENV === "production" ? 120 : 300,
  message: "Too many requests, please slow down",
});
