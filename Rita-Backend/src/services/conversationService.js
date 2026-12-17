import env from "../config/env.js";
import Conversation from "../models/modelConversation.js";
import Message from "../models/modelMessage.js";
import Fact from "../models/modelFact.js";
import Computation from "../models/modelComputation.js";
import Organization from "../models/modelOrganization.js";
import { createLlmGateway } from "../core/ai/gateway/index.js";
import { runAiTurn } from "../core/ai/orchestrator/pipeline.js";
import { emitToConversation } from "../sockets/index.js";
import { ORG_ROLES } from "../utils/userRoles.js";
import { toDecimal128 } from "../utils/money.js";
import { getPagination, pageMeta } from "../utils/queryHelpers.js";
import { fail } from "../utils/fail.js";

const buildDefaultGateway = () =>
  createLlmGateway({
    provider: env.LLM_PROVIDER,
    model: env.LLM_MODEL,
    openaiApiKey: env.OPENAI_API_KEY,
    anthropicApiKey: env.ANTHROPIC_API_KEY,
    geminiApiKey: env.GEMINI_API_KEY,
    groqApiKey: env.GROQ_API_KEY,
    timeoutMs: env.LLM_TIMEOUT_MS,
  });

// ─── Conversation CRUD ───

export const createConversation = async ({
  organizationId,
  businessId,
  userId,
  title = "",
  locale = "en",
}) => {
  const conv = await Conversation.forTenant(organizationId).create({
    businessId,
    userId,
    title: title.trim(),
    locale,
    status: "active",
    processingState: "idle",
    lastMessageAt: new Date(),
  });
  return conv.toJSON();
};

export const listConversations = async (
  organizationId,
  businessId,
  query = {},
) => {
  const { page, limit, skip } = getPagination(query, 20, 100);
  const filter = { businessId };
  if (query.status) filter.status = query.status;

  const [conversations, total] = await Promise.all([
    Conversation.forTenant(organizationId)
      .find(filter)
      .sort({ lastMessageAt: -1 })
      .skip(skip)
      .limit(limit),
    Conversation.forTenant(organizationId).countDocuments(filter),
  ]);

  return {
    conversations: conversations.map((c) => c.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const getConversationWithMessages = async (
  organizationId,
  businessId,
  conversationId,
  query = {},
) => {
  const conv = await Conversation.forTenant(organizationId).findOne({
    _id: conversationId,
    businessId,
  });
  if (!conv) {
    throw fail("Conversation not found", 404);
  }

  const { page, limit, skip } = getPagination(query, 50, 100);
  const [messages, total] = await Promise.all([
    Message.forTenant(organizationId)
      .find({ conversationId: conv._id })
      .sort({ seq: 1 })
      .skip(skip)
      .limit(limit),
    Message.forTenant(organizationId).countDocuments({
      conversationId: conv._id,
    }),
  ]);

  return {
    conversation: conv.toJSON(),
    messages: messages.map((m) => m.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const deleteConversation = async ({
  organizationId,
  businessId,
  conversationId,
  actorUserId,
  actorRole,
}) => {
  const conv = await Conversation.forTenant(organizationId).findOne({
    _id: conversationId,
    businessId,
  });
  if (!conv) {
    throw fail("Conversation not found", 404);
  }

  // Architecture §6: analyst can delete ONLY own conversations; owner/admin can delete any
  const isOwnerOrAdmin =
    actorRole === ORG_ROLES.OWNER || actorRole === ORG_ROLES.ADMIN;
  if (!isOwnerOrAdmin && String(conv.userId) !== String(actorUserId)) {
    throw fail("You can only delete your own conversations", 403);
  }

  await Promise.all([
    Message.forTenant(organizationId).deleteMany({ conversationId: conv._id }),
    Conversation.forTenant(organizationId).deleteOne({ _id: conv._id }),
  ]);

  return { deletedConversationId: String(conv._id) };
};

// ─── Send Message & Execute Grounded AI Turn ───

export const sendMessage = async ({
  organizationId,
  business,
  conversationId,
  user,
  content,
  clientMessageId = undefined,
  gateway = null,
}) => {
  const conv = await Conversation.forTenant(organizationId).findOne({
    _id: conversationId,
    businessId: business._id,
  });
  if (!conv) {
    throw fail("Conversation not found", 404);
  }
  if (conv.status === "archived") {
    throw fail("Cannot send messages to an archived conversation", 400);
  }

  // Idempotency via clientMessageId
  if (clientMessageId) {
    const existingUserMsg = await Message.forTenant(organizationId).findOne({
      conversationId: conv._id,
      clientMessageId,
    });
    if (existingUserMsg) {
      const existingAssistant = await Message.forTenant(organizationId).findOne({
        conversationId: conv._id,
        seq: existingUserMsg.seq + 1,
      });
      return {
        userMessage: existingUserMsg.toJSON(),
        assistantMessage: existingAssistant ? existingAssistant.toJSON() : null,
        duplicate: true,
      };
    }
  }

  // R-24: Enforce monthly AI message limit per organization
  const org = await Organization.findById(organizationId);
  const monthlyLimit = org?.planLimits?.aiMessagesPerMonth ?? 500;
  const startOfMonth = new Date(
    Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1),
  );
  const usedThisMonth = await Message.forTenant(organizationId).countDocuments({
    role: "assistant",
    createdAt: { $gte: startOfMonth },
  });
  if (usedThisMonth >= monthlyLimit) {
    throw fail("Monthly AI message quota exceeded for this organization", 429);
  }

  // Atomically acquire processing lock and allocate sequence numbers
  const locked = await Conversation.forTenant(organizationId).findOneAndUpdate(
    { _id: conv._id, processingState: { $ne: "processing" } },
    {
      $set: { processingState: "processing" },
      $inc: { seqCounter: 2 },
    },
    { new: true },
  );

  if (!locked) {
    throw fail(
      "Conversation is already processing another message. Please wait.",
      409,
    );
  }

  const userSeq = locked.seqCounter - 1;
  const assistantSeq = locked.seqCounter;

  const userMessageDoc = await Message.forTenant(organizationId).create({
    conversationId: conv._id,
    seq: userSeq,
    role: "user",
    content,
    status: "completed",
    clientMessageId,
  });

  const assistantMessageDoc = await Message.forTenant(organizationId).create({
    conversationId: conv._id,
    seq: assistantSeq,
    role: "assistant",
    content: "",
    status: "streaming",
  });

  emitToConversation(organizationId, conv._id, "chat:stream.start", {
    conversationId: String(conv._id),
    messageId: String(assistantMessageDoc._id),
    seq: assistantSeq,
  });

  try {
    const [facts, recentComputations, previousMessages] = await Promise.all([
      Fact.forTenant(organizationId).find({
        businessId: business._id,
        isCurrent: true,
      }),
      Computation.forTenant(organizationId)
        .find({ businessId: business._id, status: "completed" })
        .sort({ createdAt: -1 })
        .limit(5),
      Message.forTenant(organizationId)
        .find({
          conversationId: conv._id,
          seq: { $lt: userSeq },
          status: "completed",
        })
        .sort({ seq: -1 })
        .limit(12),
    ]);

    const history = previousMessages
      .reverse()
      .map((m) => ({ role: m.role, content: m.content }));

    const activeGateway = gateway || buildDefaultGateway();
    let streamedAccum = "";

    const aiResult = await runAiTurn({
      gateway: activeGateway,
      locale: conv.locale || business.locale || "en",
      userMessage: content,
      history,
      contextSummary: conv.contextSummary || "",
      businessContext: {
        niche: business.niche,
        stage: business.stage,
        bottleneck: business.bottleneck,
        baseCurrency: business.baseCurrency,
      },
      facts: facts.map((f) => f.toJSON()),
      computations: recentComputations.map((c) => c.toJSON()),
      knownNames: [business.name, user?.fullName].filter(Boolean),
      maxRepairs: env.TRUST_MAX_REPAIRS,
      onStreamChunk: (chunk) => {
        streamedAccum += chunk;
        emitToConversation(organizationId, conv._id, "chat:stream.chunk", {
          conversationId: String(conv._id),
          messageId: String(assistantMessageDoc._id),
          chunk,
        });
      },
    });

    assistantMessageDoc.content = aiResult.content || streamedAccum;
    assistantMessageDoc.status = "completed";
    assistantMessageDoc.trust = aiResult.trust;
    assistantMessageDoc.bindings = aiResult.bindings;
    assistantMessageDoc.usage = {
      model: aiResult.usage.model,
      inputTokens: aiResult.usage.inputTokens,
      outputTokens: aiResult.usage.outputTokens,
      costUsd: toDecimal128(aiResult.usage.costUsd || "0"),
      latencyMs: aiResult.usage.latencyMs,
    };
    await assistantMessageDoc.save();

    const now = new Date();
    const titleUpdate =
      !conv.title && content
        ? { title: content.trim().slice(0, 100) }
        : {};

    await Conversation.forTenant(organizationId).updateOne(
      { _id: conv._id },
      {
        $set: {
          processingState: "idle",
          lastMessageAt: now,
          ...titleUpdate,
        },
        $inc: { messageCount: 2 },
      },
    );

    const finalAssistant = assistantMessageDoc.toJSON();
    emitToConversation(organizationId, conv._id, "chat:stream.done", {
      conversationId: String(conv._id),
      message: finalAssistant,
    });

    return {
      userMessage: userMessageDoc.toJSON(),
      assistantMessage: finalAssistant,
      piiDetected: aiResult.piiDetected,
      missingDataPrompt: aiResult.missingDataPrompt,
      duplicate: false,
    };
  } catch (err) {
    assistantMessageDoc.status = "failed";
    assistantMessageDoc.error = {
      code: "AI_PIPELINE_ERROR",
      message: "Failed to generate assistant response",
    };
    await assistantMessageDoc.save();

    await Conversation.forTenant(organizationId).updateOne(
      { _id: conv._id },
      { $set: { processingState: "failed", lastMessageAt: new Date() } },
    );

    emitToConversation(organizationId, conv._id, "chat:stream.error", {
      conversationId: String(conv._id),
      messageId: String(assistantMessageDoc._id),
      code: "AI_PIPELINE_ERROR",
    });

    throw err;
  }
};
