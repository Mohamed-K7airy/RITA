import asyncWrapper from "../middleware/asyncWrapper.js";
import * as costItemService from "../services/costItemService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { send } from "../utils/respond.js";

// ─── Cost Item Handlers ───

const listCostItems = asyncWrapper(async (req, res) => {
  const data = await costItemService.listCostItems(
    req.tenant.organizationId,
    req.business._id,
    req.query,
  );
  send(res, data);
});

const createCostItem = asyncWrapper(async (req, res) => {
  const item = await costItemService.createCostItem(
    req.tenant.organizationId,
    req.business._id,
    req.body,
  );

  await logActivity({
    req,
    action: ACTIONS.COST_ITEM_CREATE,
    resource: { kind: "CostItem", id: item._id },
    changes: {
      after: {
        name: item.name,
        category: item.category,
        amount: item.amount,
      },
    },
  });

  send(res, item, 201);
});

const getCostItem = asyncWrapper(async (req, res) => {
  const item = await costItemService.getCostItem(
    req.tenant.organizationId,
    req.business._id,
    req.params.id,
  );
  send(res, item);
});

const updateCostItem = asyncWrapper(async (req, res) => {
  const item = await costItemService.updateCostItem(
    req.tenant.organizationId,
    req.business._id,
    req.params.id,
    req.body,
  );

  await logActivity({
    req,
    action: ACTIONS.COST_ITEM_UPDATE,
    resource: { kind: "CostItem", id: item._id },
    changes: { after: { name: item.name, amount: item.amount } },
  });

  send(res, item);
});

const deleteCostItem = asyncWrapper(async (req, res) => {
  const result = await costItemService.deleteCostItem(
    req.tenant.organizationId,
    req.business._id,
    req.params.id,
  );

  await logActivity({
    req,
    action: ACTIONS.COST_ITEM_DELETE,
    resource: { kind: "CostItem", id: result.deletedCostItemId },
  });

  send(res, result);
});

export default {
  listCostItems,
  createCostItem,
  getCostItem,
  updateCostItem,
  deleteCostItem,
};
