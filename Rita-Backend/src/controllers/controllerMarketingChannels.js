import asyncWrapper from "../middleware/asyncWrapper.js";
import * as channelService from "../services/marketingChannelService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { send } from "../utils/respond.js";

// ─── Marketing Channel Handlers ───

const listChannels = asyncWrapper(async (req, res) => {
  const data = await channelService.listChannels(
    req.tenant.organizationId,
    req.business._id,
    req.query,
  );
  send(res, data);
});

const createChannel = asyncWrapper(async (req, res) => {
  const channel = await channelService.createChannel(
    req.tenant.organizationId,
    req.business._id,
    req.body,
  );

  await logActivity({
    req,
    action: ACTIONS.CHANNEL_CREATE,
    resource: { kind: "MarketingChannel", id: channel._id },
    changes: {
      after: { key: channel.key, currentSpend: channel.currentSpend },
    },
  });

  send(res, channel, 201);
});

const getChannel = asyncWrapper(async (req, res) => {
  const channel = await channelService.getChannel(
    req.tenant.organizationId,
    req.business._id,
    req.params.id,
  );
  send(res, channel);
});

const updateChannel = asyncWrapper(async (req, res) => {
  const channel = await channelService.updateChannel(
    req.tenant.organizationId,
    req.business._id,
    req.params.id,
    req.body,
  );

  await logActivity({
    req,
    action: ACTIONS.CHANNEL_UPDATE,
    resource: { kind: "MarketingChannel", id: channel._id },
    changes: {
      after: { key: channel.key, currentSpend: channel.currentSpend },
    },
  });

  send(res, channel);
});

const deleteChannel = asyncWrapper(async (req, res) => {
  const result = await channelService.deleteChannel(
    req.tenant.organizationId,
    req.business._id,
    req.params.id,
  );

  await logActivity({
    req,
    action: ACTIONS.CHANNEL_DELETE,
    resource: { kind: "MarketingChannel", id: result.deletedChannelId },
  });

  send(res, result);
});

export default {
  listChannels,
  createChannel,
  getChannel,
  updateChannel,
  deleteChannel,
};
