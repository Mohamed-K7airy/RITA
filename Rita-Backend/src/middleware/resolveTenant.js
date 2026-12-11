import Organization from "../models/modelOrganization.js";
import Membership from "../models/modelMembership.js";
import { getPermissions } from "../utils/userRoles.js";
import { fail } from "../utils/fail.js";
import asyncWrapper from "./asyncWrapper.js";

const resolveTenant = asyncWrapper(async (req, _res, next) => {
  // Never accept tenant identity from client body or custom headers
  if (
    req.body &&
    typeof req.body === "object" &&
    Object.prototype.hasOwnProperty.call(req.body, "organizationId")
  ) {
    return next(
      fail("organizationId cannot be supplied in the request body", 400),
    );
  }

  const activeOrgId = req.session?.activeOrganizationId;
  if (!activeOrgId) {
    return next(fail("No active organization selected for this session", 403));
  }

  const [organization, membership] = await Promise.all([
    Organization.findById(activeOrgId),
    Membership.forTenant(activeOrgId).findOne({ userId: req.currentUser.id }),
  ]);

  if (!organization || organization.status !== "active") {
    return next(fail("Active organization is suspended or unavailable", 403));
  }

  if (!membership || membership.status !== "active") {
    return next(fail("Organization membership is inactive or revoked", 403));
  }

  req.tenant = {
    organizationId: String(organization._id),
    organization,
    membership,
    role: membership.role,
    permissions: getPermissions(membership.role),
  };

  return next();
});

export default resolveTenant;
