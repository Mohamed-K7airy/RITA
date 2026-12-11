import AppError from "./AppError.js";
import httpStatusText from "./httpStatusText.js";

export const fail = (message, code = 400, details = null) =>
  AppError.create(message, code, httpStatusText.ERROR, details);

export default fail;
