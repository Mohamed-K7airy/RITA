import env from "../config/env.js";
import { isOriginAllowed } from "../config/cors.js";
import { fail } from "../utils/fail.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const isExemptPath = (path) =>
  path.startsWith("/internal/") ||
  path.startsWith("/api/v1/internal/") ||
  path.startsWith("/webhooks/") ||
  path.startsWith("/api/v1/webhooks/");

export default function csrfGuard(req, _res, next) {
  if (SAFE_METHODS.has(req.method) || isExemptPath(req.path)) {
    return next();
  }

  const origin = req.get("origin");
  if (!origin || !isOriginAllowed(origin)) {
    return next(fail("CSRF check failed: missing or disallowed Origin", 403));
  }

  const clientHeader = req.get(env.CSRF_CLIENT_HEADER);
  if (clientHeader !== env.CSRF_CLIENT_VALUE) {
    return next(
      fail(
        `CSRF check failed: missing or invalid ${env.CSRF_CLIENT_HEADER} header`,
        403,
      ),
    );
  }

  return next();
}
