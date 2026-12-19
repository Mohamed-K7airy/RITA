import { ZodError } from "zod";
import AppError from "../utils/AppError.js";
import httpStatusText from "../utils/httpStatusText.js";
import logger from "../utils/logger.js";

const normalizeError = (err) => {
  if (err instanceof AppError) {
    return err;
  }

  if (err instanceof ZodError) {
    const details = err.issues.map((i) => ({
      path: i.path.join(".") || "_root",
      message: i.message,
    }));
    return AppError.create("Validation failed", 400, httpStatusText.ERROR, details);
  }

  if (err?.name === "CastError") {
    return AppError.create(
      `Invalid ${err.path || "identifier"}`,
      400,
      httpStatusText.ERROR,
    );
  }

  if (err?.name === "ValidationError" && err.errors) {
    const details = Object.values(err.errors).map((e) => ({
      path: e.path,
      message: e.message,
    }));
    return AppError.create(
      "Database validation failed",
      400,
      httpStatusText.ERROR,
      details,
    );
  }

  if (err?.code === 11000) {
    const fields = Object.keys(err.keyPattern || err.keyValue || {});
    const label = fields.length ? fields.join(", ") : "field";
    return AppError.create(
      `Duplicate value for ${label}`,
      409,
      httpStatusText.ERROR,
    );
  }

  if (err?.name === "JsonWebTokenError" || err?.name === "TokenExpiredError") {
    return AppError.create(
      "Invalid or expired authentication token",
      401,
      httpStatusText.ERROR,
    );
  }

  if (err?.type === "entity.parse.failed" || err?.status === 400) {
    return AppError.create("Malformed JSON request body", 400, httpStatusText.ERROR);
  }

  if (err?.isOperational && Number.isInteger(err?.statusCode) && err.statusCode >= 400 && err.statusCode < 600) {
    return AppError.create(
      err.message || "Upstream service error",
      err.statusCode,
      httpStatusText.ERROR,
    );
  }

  return null;
};

export default function errorHandler(err, req, res, _next) {
  const operational = normalizeError(err);

  if (operational) {
    const payload = {
      status: operational.statusText || httpStatusText.ERROR,
      message: operational.message,
    };
    if (operational.details) {
      payload.details = operational.details;
    }
    return res.status(operational.statusCode).json(payload);
  }

  logger.error(
    {
      err,
      requestId: req.requestId,
      method: req.method,
      path: req.originalUrl,
    },
    "Unhandled server error",
  );

  return res.status(500).json({
    status: httpStatusText.ERROR,
    message: "Internal server error",
  });
}
