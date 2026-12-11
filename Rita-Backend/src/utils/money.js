import Decimal from "decimal.js";
import mongoose from "mongoose";

Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

export const toDecimal = (value) => {
  if (value instanceof Decimal) return value;
  if (value instanceof mongoose.Types.Decimal128) {
    return new Decimal(value.toString());
  }
  if (typeof value === "string" || typeof value === "number") {
    return new Decimal(value);
  }
  throw new TypeError(`Cannot convert value to Decimal: ${typeof value}`);
};

export const toDecimalString = (value, dp = undefined) => {
  const dec = toDecimal(value);
  return dp === undefined ? dec.toString() : dec.toFixed(dp);
};

export const round2 = (value) => toDecimal(value).toFixed(2);
export const round3 = (value) => toDecimal(value).toFixed(3);
export const round4 = (value) => toDecimal(value).toFixed(4);

export const toDecimal128 = (value) => {
  if (typeof value === "string") {
    const trimmed = value.trim();
    // Validate via Decimal, then preserve exact string scale in Decimal128
    toDecimal(trimmed);
    return mongoose.Types.Decimal128.fromString(trimmed);
  }
  return mongoose.Types.Decimal128.fromString(toDecimal(value).toString());
};

export const fromDecimal128 = (value) => {
  if (value === null || value === undefined) return null;
  if (value instanceof mongoose.Types.Decimal128) return value.toString();
  if (typeof value === "object" && value.$numberDecimal) {
    return String(value.$numberDecimal);
  }
  return String(value);
};

export { Decimal };
