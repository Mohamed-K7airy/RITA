import { generateUuid } from "../utils/hash.js";

const SAFE_ID_REGEX = /^[A-Za-z0-9._-]{1,128}$/;

export default function requestId(req, res, next) {
  const incoming = req.get("X-Request-Id");
  const id =
    incoming && SAFE_ID_REGEX.test(incoming) ? incoming : generateUuid();
  req.requestId = id;
  res.setHeader("X-Request-Id", id);
  next();
}
