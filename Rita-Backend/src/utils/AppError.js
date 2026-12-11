import httpStatusText from "./httpStatusText.js";

class AppError extends Error {
  constructor(
    message,
    statusCode = 500,
    statusText = httpStatusText.ERROR,
    details = null,
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.statusText = statusText;
    this.isOperational = true;
    if (details !== null && details !== undefined) {
      this.details = details;
    }
    Error.captureStackTrace?.(this, this.constructor);
  }

  static create(
    message,
    statusCode = 500,
    statusText = httpStatusText.ERROR,
    details = null,
  ) {
    return new AppError(message, statusCode, statusText, details);
  }
}

export default AppError;
