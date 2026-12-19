import env from "../config/env.js";
import Conversation from "../models/modelConversation.js";
import Message from "../models/modelMessage.js";
import Fact from "../models/modelFact.js";
import Product from "../models/modelProduct.js";
import MarketingChannel from "../models/modelMarketingChannel.js";
import CostItem from "../models/modelCostItem.js";
import ActionPlan from "../models/modelActionPlan.js";
import Computation from "../models/modelComputation.js";
import Organization from "../models/modelOrganization.js";
import { createLlmGateway } from "../core/ai/gateway/index.js";
import {
  detectMessageLocale,
  extractFactsFromMessage,
} from "../core/ai/diagnostic/factExtractor.js";
import { runAiTurn } from "../core/ai/orchestrator/pipeline.js";
import { upsertFacts } from "./factService.js";
import { runEngineComputation } from "./computeService.js";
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
    // 1) Extract & persist any canonical business facts explicitly stated by the user
    const extractedFactInputs = extractFactsFromMessage(
      content,
      business.baseCurrency || "EGP",
    );
    let extractedFacts = [];
    if (extractedFactInputs.length > 0) {
      try {
        const upserted = await upsertFacts({
          organizationId,
          businessId: business._id,
          facts: extractedFactInputs,
          createdBy: user?.id ?? null,
        });
        extractedFacts = upserted.facts || [];
      } catch {
        // Non-blocking: proceed with existing facts if an individual batch constraint fails
      }
    }

    const [
      initialFacts,
      initialComputations,
      previousMessages,
      products,
      channels,
      costItems,
      activePlan,
    ] = await Promise.all([
      Fact.forTenant(organizationId).find({
        businessId: business._id,
        isCurrent: true,
      }),
      Computation.forTenant(organizationId)
        .find({ businessId: business._id, status: "completed" })
        .sort({ createdAt: -1 })
        .limit(2),
      Message.forTenant(organizationId)
        .find({
          conversationId: conv._id,
          seq: { $lt: userSeq },
          status: "completed",
        })
        .sort({ seq: -1 })
        .limit(6),
      Product.forTenant(organizationId)
        .find({ businessId: business._id, isDeleted: { $ne: true } })
        .limit(15),
      MarketingChannel.forTenant(organizationId)
        .find({ businessId: business._id, isActive: { $ne: false } })
        .limit(15),
      CostItem.forTenant(organizationId)
        .find({ businessId: business._id })
        .limit(15),
      ActionPlan.forTenant(organizationId).findOne({
        businessId: business._id,
        status: "active",
      }),
    ]);

    let factsJson = initialFacts.map((f) => f.toJSON());
    let computationsJson = initialComputations.map((c) => c.toJSON());

    // 2) Auto-compute deterministic Unit Economics whenever core facts exist (falling back to last completed inputs)
    const factMap = new Map(factsJson.map((f) => [f.key, f]));
    const lastUnitEconInputs =
      computationsJson.find((c) => c.model === "unit_economics_scenarios")
        ?.inputs || {};
    const numFact = (key, fallback = null) => {
      const f = factMap.get(key);
      if (!f || f.valueNumber === null || f.valueNumber === undefined) {
        return fallback;
      }
      return String(f.valueNumber);
    };
    const inputFallback = (camelKey, defVal) =>
      lastUnitEconInputs[camelKey] !== undefined &&
      lastUnitEconInputs[camelKey] !== null
        ? String(lastUnitEconInputs[camelKey])
        : defVal;

    const aovVal = numFact("avg_order_value", inputFallback("avgOrderValue", null));
    const cogsVal = numFact("cogs_per_order", inputFallback("cogsPerOrder", null));
    const ordersVal = numFact("monthly_orders", inputFallback("monthlyOrders", null));
    if (
      aovVal &&
      Number(aovVal) > 0 &&
      cogsVal !== null &&
      Number(cogsVal) >= 0 &&
      ordersVal &&
      Number(ordersVal) > 0
    ) {
      try {
        const fixedFromCosts = costItems
          .filter((c) => c.period === "monthly")
          .reduce((acc, c) => acc + Number(c.amount?.toString?.() ?? c.amount ?? 0), 0);
        const baseShip = Number(
          numFact("shipping_cost_per_order", inputFallback("shippingCostPerOrder", "0")),
        );
        const extraVar = Number(numFact("variable_cost_per_order", "0"));
        const combinedShip = (baseShip + (Number.isFinite(extraVar) && extraVar > 0 ? extraVar : 0)).toFixed(2);
        const returnShip = inputFallback(
          "returnShippingCostPerOrder",
          baseShip.toFixed(2),
        );
        const engineRes = await runEngineComputation({
          organizationId,
          businessId: business._id,
          model: "unit_economics_scenarios",
          inputs: {
            currency: business.baseCurrency || "EGP",
            avgOrderValue: aovVal,
            cogsPerOrder: cogsVal,
            shippingCostPerOrder: combinedShip,
            returnShippingCostPerOrder: returnShip,
            returnRate: numFact("return_rate", inputFallback("returnRate", "0")),
            paymentFeeRate: numFact("payment_fee_rate", inputFallback("paymentFeeRate", "0")),
            cac: numFact("cac", inputFallback("cac", "0")),
            monthlyOrders: ordersVal,
            monthlyFixedCosts: numFact(
              "monthly_fixed_costs",
              inputFallback(
                "monthlyFixedCosts",
                fixedFromCosts > 0 ? fixedFromCosts.toFixed(2) : "0",
              ),
            ),
          },
          useCache: true,
          persistDerivedFacts: true,
          userId: user?.id ?? null,
        });
        if (engineRes?.computation) {
          const existsInList = computationsJson.some(
            (c) => String(c._id) === String(engineRes.computation._id),
          );
          if (!existsInList) {
            computationsJson = [engineRes.computation, ...computationsJson].slice(0, 6);
          }
          if (!engineRes.cached) {
            const refreshedFacts = await Fact.forTenant(organizationId).find({
              businessId: business._id,
              isCurrent: true,
            });
            factsJson = refreshedFacts.map((f) => f.toJSON());
          }
        }
      } catch {
        // Non-blocking: continue with existing computations if inputs are outside valid domain
      }
    }

    const history = previousMessages
      .reverse()
      .map((m) => ({ role: m.role, content: m.content }));

    const activeLocale = detectMessageLocale(
      content,
      conv.locale || business.locale || "en",
    );

    // Build concise memory summary of verified state so long conversations keep context
    const latestFactSummary = factsJson
      .filter((f) => f.valueNumber !== null && f.valueNumber !== undefined)
      .slice(0, 12)
      .map((f) => `${f.key}=${f.valueNumber}${f.currency ? ` ${f.currency}` : ""}`)
      .join(", ");
    const runningContextSummary = [
      conv.contextSummary || "",
      latestFactSummary ? `Verified business facts: ${latestFactSummary}.` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const activeGateway = gateway || buildDefaultGateway();
    let streamedAccum = "";

    const aiResult = await runAiTurn({
      gateway: activeGateway,
      locale: activeLocale,
      userMessage: content,
      history,
      contextSummary: runningContextSummary,
      businessContext: {
        name: business.name,
        niche: business.niche,
        stage: business.stage,
        bottleneck: business.bottleneck,
        baseCurrency: business.baseCurrency,
        products: products.map((p) => p.toJSON()),
        channels: channels.map((c) => c.toJSON()),
        costItems: costItems.map((c) => c.toJSON()),
        activePlanSteps: activePlan ? activePlan.toJSON().steps || [] : [],
      },
      facts: factsJson,
      computations: computationsJson,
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

    const finalContent = String(aiResult.content || streamedAccum || "").trim();
    if (!finalContent) {
      const emptyErr = new Error("Assistant returned an empty response");
      emptyErr.statusCode = 502;
      emptyErr.isOperational = true;
      throw emptyErr;
    }

    assistantMessageDoc.content = finalContent;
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
    const nextSummary = latestFactSummary
      ? `Latest verified metrics (${activeLocale}): ${latestFactSummary}`.slice(0, 1000)
      : conv.contextSummary || "";

    await Conversation.forTenant(organizationId).updateOne(
      { _id: conv._id },
      {
        $set: {
          processingState: "idle",
          lastMessageAt: now,
          locale: activeLocale,
          contextSummary: nextSummary,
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
      extractedFacts,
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

// ─── Edit User Message & Re-run AI Turn ───

export const editMessage = async ({
  organizationId,
  business,
  conversationId,
  messageId,
  user,
  content,
  gateway = null,
}) => {
  const conv = await Conversation.forTenant(organizationId).findOne({
    _id: conversationId,
    businessId: business._id,
  });
  if (!conv) {
    throw fail("Conversation not found", 404);
  }

  const target = await Message.forTenant(organizationId).findOne({
    _id: messageId,
    conversationId: conv._id,
  });
  if (!target) {
    throw fail("Message not found", 404);
  }
  if (target.role !== "user") {
    throw fail("Only user messages can be edited", 400);
  }

  // Delete target user message and every message after it, then re-send cleanly
  await Message.forTenant(organizationId).deleteMany({
    conversationId: conv._id,
    seq: { $gte: target.seq },
  });

  const remainingCount = await Message.forTenant(organizationId).countDocuments({
    conversationId: conv._id,
  });
  await Conversation.forTenant(organizationId).updateOne(
    { _id: conv._id },
    { $set: { messageCount: remainingCount, processingState: "idle" } },
  );

  const result = await sendMessage({
    organizationId,
    business,
    conversationId,
    user,
    content,
    gateway,
  });

  return {
    ...result,
    truncatedFromSeq: target.seq,
  };
};

// ─── Regenerate Assistant Response ───

export const regenerateMessage = async ({
  organizationId,
  business,
  conversationId,
  messageId,
  user,
  gateway = null,
}) => {
  const conv = await Conversation.forTenant(organizationId).findOne({
    _id: conversationId,
    businessId: business._id,
  });
  if (!conv) {
    throw fail("Conversation not found", 404);
  }

  const target = await Message.forTenant(organizationId).findOne({
    _id: messageId,
    conversationId: conv._id,
  });
  if (!target) {
    throw fail("Message not found", 404);
  }

  let userMsg = target;
  if (target.role !== "user") {
    userMsg = await Message.forTenant(organizationId)
      .findOne({
        conversationId: conv._id,
        seq: { $lt: target.seq },
        role: "user",
      })
      .sort({ seq: -1 });
    if (!userMsg) {
      throw fail("No preceding user message found to regenerate from", 400);
    }
  }

  const savedContent = userMsg.content;
  const truncatedFromSeq = userMsg.seq;

  await Message.forTenant(organizationId).deleteMany({
    conversationId: conv._id,
    seq: { $gte: truncatedFromSeq },
  });

  const remainingCount = await Message.forTenant(organizationId).countDocuments({
    conversationId: conv._id,
  });
  await Conversation.forTenant(organizationId).updateOne(
    { _id: conv._id },
    { $set: { messageCount: remainingCount, processingState: "idle" } },
  );

  const result = await sendMessage({
    organizationId,
    business,
    conversationId,
    user,
    content: savedContent,
    gateway,
  });

  return {
    ...result,
    truncatedFromSeq,
  };
};
