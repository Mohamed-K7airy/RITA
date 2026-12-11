import jwt from "jsonwebtoken";
import env from "../config/env.js";

export const generateAccessToken = ({ sub, sid }) => {
  if (!sub || !sid) {
    throw new Error("generateAccessToken requires sub and sid");
  }
  return jwt.sign({ sub: String(sub), sid: String(sid) }, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN,
  });
};

export const verifyAccessToken = (token) =>
  jwt.verify(token, env.JWT_ACCESS_SECRET);

export default generateAccessToken;
