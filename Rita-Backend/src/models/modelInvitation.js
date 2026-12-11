import mongoose from "mongoose";
import { INVITATION_STATUSES } from "../config/taxonomy.js";
import { INVITABLE_ROLES } from "../utils/userRoles.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const invitationSchema = new mongoose.Schema({
  email: {
    type: String,
    required: [true, "Email is required"],
    lowercase: true,
    trim: true,
    maxlength: 254,
  },
  role: {
    type: String,
    enum: INVITABLE_ROLES,
    required: true,
  },
  tokenHash: {
    type: String,
    required: true,
    unique: true,
    select: false,
  },
  invitedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  status: {
    type: String,
    enum: INVITATION_STATUSES,
    default: "pending",
    required: true,
  },
  // Boolean equality key for portable MongoDB partial unique index (R-04)
  isPending: {
    type: Boolean,
    default: true,
    required: true,
  },
  acceptedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  acceptedAt: {
    type: Date,
    default: null,
  },
  expiresAt: {
    type: Date,
    required: true,
  },
});

invitationSchema.pre("validate", function syncIsPending() {
  this.isPending = this.status === "pending";
});

invitationSchema.plugin(decimalTransformPlugin);
invitationSchema.plugin(tenantScopePlugin);

invitationSchema.index(
  { organizationId: 1, email: 1 },
  {
    unique: true,
    partialFilterExpression: { isPending: true },
    name: "unique_pending_invitation_per_org_email",
  },
);
invitationSchema.index({ organizationId: 1, createdAt: -1 });
invitationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const Invitation = mongoose.model("Invitation", invitationSchema);
export default Invitation;
