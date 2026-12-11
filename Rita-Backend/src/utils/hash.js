import crypto from "crypto";

export const sha256 = (value) =>
  crypto.createHash("sha256").update(String(value)).digest("hex");

export const generateRandomToken = (bytes = 32) =>
  crypto.randomBytes(bytes).toString("hex");

export const generateUuid = () => crypto.randomUUID();

export const timingSafeEqualHex = (hexA, hexB) => {
  if (typeof hexA !== "string" || typeof hexB !== "string") return false;
  if (hexA.length !== hexB.length) return false;
  const bufA = Buffer.from(hexA, "hex");
  const bufB = Buffer.from(hexB, "hex");
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};
