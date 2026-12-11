import { fail } from "../utils/fail.js";

export default function notFound(req, _res, next) {
  return next(fail(`Route ${req.method} ${req.originalUrl} not found`, 404));
}
