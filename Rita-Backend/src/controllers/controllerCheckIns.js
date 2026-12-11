import asyncWrapper from "../middleware/asyncWrapper.js";
import * as checkInService from "../services/checkInService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { send } from "../utils/respond.js";

const listCheckIns = asyncWrapper(async (req, res) => {
  const data = await checkInService.listCheckIns(
    req.tenant.organizationId,
    req.business._id,
    req.query,
  );
  send(res, data);
});

const createCheckIn = asyncWrapper(async (req, res) => {
  const checkIn = await checkInService.createCheckIn({
    organization: req.tenant.organization,
    business: req.business,
    userId: req.currentUser.id,
    payload: req.body,
  });

  await logActivity({
    req,
    action: ACTIONS.CHECKIN_CREATE,
    resource: { kind: "CheckIn", id: checkIn._id },
    changes: { after: { weekStart: checkIn.weekStart } },
  });

  send(res, checkIn, 201);
});

export default {
  listCheckIns,
  createCheckIn,
};
