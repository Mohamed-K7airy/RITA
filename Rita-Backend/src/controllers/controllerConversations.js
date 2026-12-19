import asyncWrapper from "../middleware/asyncWrapper.js";
import * as conversationService from "../services/conversationService.js";
import { ACTIONS, logActivity } from "../utils/logActivity.js";
import { send } from "../utils/respond.js";

// ─── Conversation & AI Turn Handlers ───

const listConversations = asyncWrapper(async (req, res) => {
  const data = await conversationService.listConversations(
    req.tenant.organizationId,
    req.business._id,
    req.query,
  );
  send(res, data);
});

const createConversation = asyncWrapper(async (req, res) => {
  const conv = await conversationService.createConversation({
    organizationId: req.tenant.organizationId,
    businessId: req.business._id,
    userId: req.currentUser.id,
    title: req.body.title,
    locale: req.body.locale || req.business.locale || "en",
  });

  await logActivity({
    req,
    action: ACTIONS.CONVERSATION_CREATE,
    resource: { kind: "Conversation", id: conv._id },
  });

  send(res, conv, 201);
});

const getConversation = asyncWrapper(async (req, res) => {
  const data = await conversationService.getConversationWithMessages(
    req.tenant.organizationId,
    req.business._id,
    req.params.id,
    req.query,
  );
  send(res, data);
});

const sendMessage = asyncWrapper(async (req, res) => {
  const result = await conversationService.sendMessage({
    organizationId: req.tenant.organizationId,
    business: req.business,
    conversationId: req.params.id,
    user: req.currentUser,
    content: req.body.content,
    clientMessageId: req.body.clientMessageId,
  });

  if (!result.duplicate) {
    await logActivity({
      req,
      action: ACTIONS.CONVERSATION_MESSAGE_SEND,
      resource: { kind: "Conversation", id: req.params.id },
      changes: {
        after: {
          trustState: result.assistantMessage?.trust?.state || null,
          repairAttempts: result.assistantMessage?.trust?.repairAttempts ?? 0,
        },
      },
    });
  }

  send(res, result, result.duplicate ? 200 : 201);
});

const deleteConversation = asyncWrapper(async (req, res) => {
  const result = await conversationService.deleteConversation({
    organizationId: req.tenant.organizationId,
    businessId: req.business._id,
    conversationId: req.params.id,
    actorUserId: req.currentUser.id,
    actorRole: req.tenant.role,
  });

  await logActivity({
    req,
    action: ACTIONS.CONVERSATION_DELETE,
    resource: { kind: "Conversation", id: result.deletedConversationId },
  });

  send(res, result);
});

const editMessage = asyncWrapper(async (req, res) => {
  const result = await conversationService.editMessage({
    organizationId: req.tenant.organizationId,
    business: req.business,
    conversationId: req.params.id,
    messageId: req.params.messageId,
    user: req.currentUser,
    content: req.body.content,
  });

  await logActivity({
    req,
    action: ACTIONS.CONVERSATION_MESSAGE_SEND,
    resource: { kind: "Conversation", id: req.params.id },
    changes: {
      after: {
        edited: true,
        trustState: result.assistantMessage?.trust?.state || null,
      },
    },
  });

  send(res, result, 200);
});

const regenerateMessage = asyncWrapper(async (req, res) => {
  const result = await conversationService.regenerateMessage({
    organizationId: req.tenant.organizationId,
    business: req.business,
    conversationId: req.params.id,
    messageId: req.params.messageId,
    user: req.currentUser,
  });

  await logActivity({
    req,
    action: ACTIONS.CONVERSATION_MESSAGE_SEND,
    resource: { kind: "Conversation", id: req.params.id },
    changes: {
      after: {
        regenerated: true,
        trustState: result.assistantMessage?.trust?.state || null,
      },
    },
  });

  send(res, result, 200);
});

export default {
  listConversations,
  createConversation,
  getConversation,
  sendMessage,
  editMessage,
  regenerateMessage,
  deleteConversation,
};
