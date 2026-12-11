import { fail } from "../utils/fail.js";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export const hasUnsafeKey = (value, depth = 0) => {
  if (depth > 20 || value === null || value === undefined) return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasUnsafeKey(item, depth + 1));
  }
  if (typeof value === "object") {
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEYS.has(key) || key.startsWith("$") || key.includes(".")) {
        return true;
      }
      if (hasUnsafeKey(value[key], depth + 1)) {
        return true;
      }
    }
  }
  return false;
};

// Express 5 safe: validates without mutating req.query getter
export default function sanitize(req, _res, next) {
  if (
    hasUnsafeKey(req.body) ||
    hasUnsafeKey(req.query) ||
    hasUnsafeKey(req.params)
  ) {
    return next(fail("Invalid request payload: prohibited key characters", 400));
  }
  return next();
}
