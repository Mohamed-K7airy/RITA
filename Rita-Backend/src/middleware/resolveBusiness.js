import Business from "../models/modelBusiness.js";
import { assertId } from "../utils/queryHelpers.js";
import { fail } from "../utils/fail.js";
import asyncWrapper from "./asyncWrapper.js";

const resolveBusiness = asyncWrapper(async (req, _res, next) => {
  const businessId = req.params.businessId;
  assertId(businessId, "businessId");

  const business = await Business.forTenant(req.tenant.organizationId).findOne({
    _id: businessId,
    isDeleted: false,
  });

  if (!business) {
    return next(fail("Business not found", 404));
  }

  req.business = business;
  return next();
});

export default resolveBusiness;
