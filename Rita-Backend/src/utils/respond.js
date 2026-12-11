import httpStatusText from "./httpStatusText.js";

export const send = (res, data = null, code = 200, message = undefined) => {
  const payload = { status: httpStatusText.SUCCESS };
  if (message) payload.message = message;
  payload.data = data;
  return res.status(code).json(payload);
};

export default send;
