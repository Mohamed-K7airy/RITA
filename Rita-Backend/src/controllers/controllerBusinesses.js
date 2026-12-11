import asyncWrapper from "../middleware/asyncWrapper.js";
import * as businessService from "../services/businessService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { send } from "../utils/respond.js";

// ─── Business Handlers ───

const listBusinesses = asyncWrapper(async (req, res) => {
  const data = await businessService.listBusinesses(
    req.tenant.organizationId,
    req.query,
  );
  send(res, data);
});

const createBusiness = asyncWrapper(async (req, res) => {
  const business = await businessService.createBusiness(
    req.tenant.organizationId,
    req.body,
  );

  await logActivity({
    req,
    action: ACTIONS.BUSINESS_CREATE,
    resource: { kind: "Business", id: business._id },
    changes: { after: { name: business.name, niche: business.niche } },
  });

  send(res, business, 201);
});

const getBusiness = asyncWrapper(async (req, res) => {
  send(res, req.business.toJSON());
});

const updateBusiness = asyncWrapper(async (req, res) => {
  const { business, before, after } = await businessService.updateBusiness(
    req.tenant.organizationId,
    req.business._id,
    req.body,
  );

  await logActivity({
    req,
    action: ACTIONS.BUSINESS_UPDATE,
    resource: { kind: "Business", id: business._id },
    changes: { before, after },
  });

  send(res, business);
});

const deleteBusiness = asyncWrapper(async (req, res) => {
  const result = await businessService.softDeleteBusiness(
    req.tenant.organizationId,
    req.business._id,
  );

  await logActivity({
    req,
    action: ACTIONS.BUSINESS_DELETE,
    resource: { kind: "Business", id: result.deletedBusinessId },
  });

  send(res, result);
});

export default {
  listBusinesses,
  createBusiness,
  getBusiness,
  updateBusiness,
  deleteBusiness,
};
