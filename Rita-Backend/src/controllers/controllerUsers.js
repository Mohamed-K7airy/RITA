import asyncWrapper from "../middleware/asyncWrapper.js";
import User from "../models/modelUser.js";
import { fail } from "../utils/fail.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { pick } from "../utils/queryHelpers.js";
import { send } from "../utils/respond.js";

const UPDATABLE_FIELDS = ["fullName", "phone", "preferredLocale"];

// ─── Self Profile Handlers ───

const getProfile = asyncWrapper(async (req, res, next) => {
  const user = await User.findById(req.currentUser.id);
  if (!user) return next(fail("User not found", 404));
  send(res, user.toJSON());
});

const updateProfile = asyncWrapper(async (req, res, next) => {
  const updates = pick(req.body, UPDATABLE_FIELDS);
  const user = await User.findById(req.currentUser.id);
  if (!user) return next(fail("User not found", 404));

  const before = pick(user, UPDATABLE_FIELDS);
  Object.assign(user, updates);
  await user.save();

  await logActivity({
    req,
    organizationId: req.session.activeOrganizationId,
    actorId: user._id,
    action: ACTIONS.USER_PROFILE_UPDATE,
    resource: { kind: "User", id: user._id },
    changes: { before, after: pick(user, UPDATABLE_FIELDS) },
  });

  send(res, user.toJSON());
});

export default {
  getProfile,
  updateProfile,
};
