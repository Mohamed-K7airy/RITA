import mongoose from "mongoose";
import httpStatusText from "../utils/httpStatusText.js";

export default function dbGuard(_req, res, next) {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      status: httpStatusText.ERROR,
      message: "Database unavailable. Please try again shortly.",
    });
  }

  return next();
}
