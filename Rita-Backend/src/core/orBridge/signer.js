import crypto from "crypto";

export const MAX_TIMESTAMP_SKEW_SECONDS = 60;

export const computeOrSignature = ({ timestamp, rawBody, secret }) => {
  if (!secret) throw new Error("OR HMAC secret is required for signing");
  return crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
};

export const buildSignedHeaders = ({
  rawBody,
  secret,
  serviceToken,
  nowMs = Date.now(),
}) => {
  const timestamp = String(Math.floor(nowMs / 1000));
  const signature = computeOrSignature({ timestamp, rawBody, secret });
  const headers = {
    "Content-Type": "application/json",
    "X-Timestamp": timestamp,
    "X-Signature": signature,
  };
  if (serviceToken) {
    headers.Authorization = `Bearer ${serviceToken}`;
  }
  return headers;
};

export const verifyOrSignature = ({
  timestamp,
  signature,
  rawBody,
  secret,
  nowMs = Date.now(),
}) => {
  if (!timestamp || !signature || !secret) return false;
  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum)) return false;

  const skew = Math.abs(Math.floor(nowMs / 1000) - tsNum);
  if (skew > MAX_TIMESTAMP_SKEW_SECONDS) return false;

  const expected = computeOrSignature({ timestamp: String(timestamp), rawBody, secret });
  const sigBuf = Buffer.from(String(signature), "hex");
  const expBuf = Buffer.from(expected, "hex");
  if (sigBuf.length !== expBuf.length || sigBuf.length === 0) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
};
