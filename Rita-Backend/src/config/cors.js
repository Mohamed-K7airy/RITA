import env from "./env.js";
import { fail } from "../utils/fail.js";

export const isOriginAllowed = (origin) => {
  if (!origin) return false;
  return env.CORS_ORIGINS.includes(origin);
};

export const corsOptions = {
  origin: (origin, callback) => {
    // Allow non-browser / same-origin requests with no Origin header on safe endpoints;
    // unsafe methods are separately protected by csrfGuard.
    if (!origin) {
      return callback(null, true);
    }
    if (isOriginAllowed(origin)) {
      return callback(null, true);
    }
    return callback(fail("Origin not allowed by CORS policy", 403));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "X-Request-Id",
    env.CSRF_CLIENT_HEADER,
  ],
  exposedHeaders: ["X-Request-Id"],
  maxAge: 600,
};

export default corsOptions;
