import mongoose from "mongoose";

const convertDecimals = (value) => {
  if (value === null || value === undefined) return value;
  if (value instanceof mongoose.Types.Decimal128) {
    return value.toString();
  }
  if (value instanceof Date || value instanceof mongoose.Types.ObjectId) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(convertDecimals);
  }
  if (typeof value === "object") {
    if (typeof value.$numberDecimal === "string") {
      return value.$numberDecimal;
    }
    for (const key of Object.keys(value)) {
      value[key] = convertDecimals(value[key]);
    }
  }
  return value;
};

export const decimalTransformPlugin = (schema) => {
  schema.set("timestamps", true);
  schema.set("versionKey", "rev");

  const transform = (_doc, ret) => {
    convertDecimals(ret);
    delete ret.__v;
    return ret;
  };

  schema.set("toJSON", { virtuals: true, transform });
  schema.set("toObject", { virtuals: true, transform });
};

export default decimalTransformPlugin;
