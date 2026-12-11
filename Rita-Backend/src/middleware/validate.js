import { fail } from "../utils/fail.js";

const formatZodIssues = (issues) =>
  issues.map((issue) => ({
    path: issue.path.join(".") || "_root",
    message: issue.message,
  }));

export const validate = (schemas = {}) => (req, _res, next) => {
  req.validated = req.validated || {};

  if (schemas.params) {
    const parsed = schemas.params.safeParse(req.params);
    if (!parsed.success) {
      return next(
        fail("Validation failed", 400, formatZodIssues(parsed.error.issues)),
      );
    }
    req.validated.params = parsed.data;
  }

  if (schemas.query) {
    const parsed = schemas.query.safeParse(req.query);
    if (!parsed.success) {
      return next(
        fail("Validation failed", 400, formatZodIssues(parsed.error.issues)),
      );
    }
    req.validated.query = parsed.data;
  }

  if (schemas.body) {
    const parsed = schemas.body.safeParse(req.body);
    if (!parsed.success) {
      return next(
        fail("Validation failed", 400, formatZodIssues(parsed.error.issues)),
      );
    }
    req.body = parsed.data;
    req.validated.body = parsed.data;
  }

  return next();
};

export default validate;
