import pino from "pino";
import env from "../config/env.js";

const logger = pino({
  level: env.NODE_ENV === "test" ? "silent" : env.LOG_LEVEL,
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "res.headers['set-cookie']",
      "*.password",
      "*.passwordHash",
      "*.refreshToken",
      "*.refreshTokenHash",
      "*.accessToken",
      "*.token",
      "*.tokenHash",
      "*.secret",
    ],
    censor: "[REDACTED]",
  },
  base: {
    service: "rita-backend",
    env: env.NODE_ENV,
  },
});

export default logger;
