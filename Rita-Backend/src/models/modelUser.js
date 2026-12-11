import mongoose from "mongoose";
import { LOCALES, USER_STATUSES } from "../config/taxonomy.js";
import { PLATFORM_ROLES, PLATFORM_ROLE_VALUES } from "../utils/userRoles.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const tokenMetaSchema = new mongoose.Schema(
  {
    tokenHash: { type: String },
    expiresAt: { type: Date },
  },
  { _id: false },
);

const avatarSchema = new mongoose.Schema(
  {
    url: { type: String, trim: true },
    publicId: { type: String, trim: true },
  },
  { _id: false },
);

const userSchema = new mongoose.Schema({
  email: {
    type: String,
    required: [true, "Email is required"],
    unique: true,
    lowercase: true,
    trim: true,
    maxlength: 254,
    match: [EMAIL_REGEX, "Invalid email address"],
  },
  passwordHash: {
    type: String,
    required: [true, "Password hash is required"],
    select: false,
  },
  fullName: {
    type: String,
    required: [true, "Full name is required"],
    trim: true,
    minlength: 2,
    maxlength: 100,
  },
  phone: {
    type: String,
    trim: true,
    maxlength: 30,
  },
  preferredLocale: {
    type: String,
    enum: LOCALES,
    default: "en",
    required: true,
  },
  platformRole: {
    type: String,
    enum: PLATFORM_ROLE_VALUES,
    default: PLATFORM_ROLES.USER,
    required: true,
  },
  status: {
    type: String,
    enum: USER_STATUSES,
    // MVP auto-activation while real email sending is deferred (Q7)
    default: "active",
    required: true,
  },
  emailVerifiedAt: {
    type: Date,
    default: null,
  },
  activation: {
    type: tokenMetaSchema,
    select: false,
  },
  passwordReset: {
    type: tokenMetaSchema,
    select: false,
  },
  passwordChangedAt: {
    type: Date,
    default: null,
  },
  lastLoginAt: {
    type: Date,
    default: null,
  },
  failedLoginCount: {
    type: Number,
    default: 0,
    min: 0,
  },
  lockedUntil: {
    type: Date,
    default: null,
  },
  avatar: {
    type: avatarSchema,
    default: null,
  },
});

userSchema.plugin(decimalTransformPlugin);

const baseToJSON = userSchema.get("toJSON");
userSchema.set("toJSON", {
  ...baseToJSON,
  transform: (doc, ret, options) => {
    if (baseToJSON?.transform) {
      baseToJSON.transform(doc, ret, options);
    }
    delete ret.passwordHash;
    delete ret.activation;
    delete ret.passwordReset;
    return ret;
  },
});

userSchema.index({ status: 1 });

const User = mongoose.model("User", userSchema);
export default User;
