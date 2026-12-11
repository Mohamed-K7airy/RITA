import mongoose from "mongoose";
import { MEMBERSHIP_STATUSES } from "../config/taxonomy.js";
import { ORG_ROLES, ORG_ROLE_VALUES } from "../utils/userRoles.js";
import decimalTransformPlugin from "./plugins/decimalTransform.js";
import tenantScopePlugin from "./plugins/tenantScope.js";

const membershipSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  role: {
    type: String,
    enum: ORG_ROLE_VALUES,
    required: true,
  },
  status: {
    type: String,
    enum: MEMBERSHIP_STATUSES,
    default: "active",
    required: true,
  },
  invitedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  joinedAt: {
    type: Date,
    default: Date.now,
    required: true,
  },
});

membershipSchema.plugin(decimalTransformPlugin);
membershipSchema.plugin(tenantScopePlugin);

membershipSchema.index({ organizationId: 1, userId: 1 }, { unique: true });
membershipSchema.index({ userId: 1, status: 1 });
// Enforce single-owner invariant per organization at the DB level (Q8 / R-03)
membershipSchema.index(
  { organizationId: 1 },
  {
    unique: true,
    partialFilterExpression: { role: ORG_ROLES.OWNER },
    name: "unique_single_owner_per_org",
  },
);

const Membership = mongoose.model("Membership", membershipSchema);
export default Membership;
