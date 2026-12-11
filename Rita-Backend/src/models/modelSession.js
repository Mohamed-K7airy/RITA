import mongoose from "mongoose";
import decimalTransformPlugin from "./plugins/decimalTransform.js";

const sessionSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  activeOrganizationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Organization",
    default: null,
  },
  refreshTokenHash: {
    type: String,
    required: true,
    unique: true,
    select: false,
  },
  family: {
    type: String,
    required: true,
  },
  userAgent: {
    type: String,
    maxlength: 500,
    default: "",
  },
  ip: {
    type: String,
    maxlength: 100,
    default: "",
  },
  expiresAt: {
    type: Date,
    required: true,
  },
  revokedAt: {
    type: Date,
    default: null,
  },
  revokedReason: {
    type: String,
    maxlength: 120,
    default: null,
  },
  replacedBySessionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Session",
    default: null,
  },
});

sessionSchema.plugin(decimalTransformPlugin);

sessionSchema.index({ userId: 1, revokedAt: 1 });
sessionSchema.index({ family: 1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const Session = mongoose.model("Session", sessionSchema);
export default Session;
