import { filterPii } from "../../pii/piiFilter.js";
import { buildNumberRegistry } from "../../trust/numberRegistry.js";
import { verifyAndEnforceTrust } from "../../trust/repairPolicy.js";
import { createStreamingTrustGate } from "../../trust/streamGate.js";
import {
  buildRepairPrompt,
  buildSystemPrompt,
} from "../prompts/systemPrompts.js";

const MAX_HISTORY_MESSAGES = 6;
const MAX_ASSISTANT_HISTORY_CHARS = 900;

/**
 * Deterministic step-by-step AI Turn Pipeline (Architecture §2 & §4).
 * Pure Node.js: no Express, no Mongoose.
 */
export const runAiTurn = async ({
  gateway,
  locale = "en",
  userMessage,
  history = [],
  contextSummary = "",
  businessContext = {},
  facts = [],
  computations = [],
  knownNames = [],
  maxRepairs = 1,
  onStreamChunk = null,
  signal = undefined,
}) => {
  // 1) PII filter before any text leaves Node for an external LLM (A-15)
  const piiResult = filterPii(userMessage, { knownNames });
  const sanitizedHistory = history.slice(-MAX_HISTORY_MESSAGES).map((m) => {
    const clean = filterPii(m.content, { knownNames }).sanitizedText;
    const trimmed =
      m.role === "assistant" && clean.length > MAX_ASSISTANT_HISTORY_CHARS
        ? `${clean.slice(0, MAX_ASSISTANT_HISTORY_CHARS)}...`
        : clean;
    return { role: m.role, content: trimmed };
  });

  // 2) Build per-turn Number Registry (facts + computations + current message + recent history)
  const registry = buildNumberRegistry({
    facts,
    computations,
    userMessage: piiResult.sanitizedText,
    history: sanitizedHistory,
  });
  const registryEntries = registry.list();

  // 3) Build system prompt + conversation messages
  const systemPrompt = buildSystemPrompt({
    locale,
    businessContext,
    registryEntries,
    contextSummary,
  });

  const promptMessages = [
    ...sanitizedHistory,
    { role: "user", content: piiResult.sanitizedText },
  ];

  // 4) Generate primary response via Multi-Provider Gateway
  const primary = await gateway.generate({
    systemPrompt,
    messages: promptMessages,
    locale,
    registryEntries,
    signal,
  });

  let totalInputTokens = primary.usage?.inputTokens ?? 0;
  let totalOutputTokens = primary.usage?.outputTokens ?? 0;
  let totalLatencyMs = primary.usage?.latencyMs ?? 0;
  const modelUsed = primary.usage?.model || gateway.provider;

  // 5) Enforce zero-unverified-numbers policy (Placeholder binding + bounded repair + masking)
  const trustResult = await verifyAndEnforceTrust({
    initialText: primary.text,
    structuredRecommendation: primary.structuredRecommendation ?? null,
    registry,
    locale,
    maxRepairs,
    repairFn: async ({ rejectedNumbers, previousText }) => {
      const repairMsg = buildRepairPrompt({ rejectedNumbers, locale });
      const repaired = await gateway.generate({
        systemPrompt,
        messages: [
          ...promptMessages,
          { role: "assistant", content: previousText },
          { role: "user", content: repairMsg },
        ],
        locale,
        registryEntries,
        signal,
      });
      totalInputTokens += repaired.usage?.inputTokens ?? 0;
      totalOutputTokens += repaired.usage?.outputTokens ?? 0;
      totalLatencyMs += repaired.usage?.latencyMs ?? 0;
      return {
        text: repaired.text,
        structuredRecommendation: repaired.structuredRecommendation,
      };
    },
  });

  // 6) Stream verified/masked output through the streaming trust gate
  if (typeof onStreamChunk === "function") {
    const gate = createStreamingTrustGate({
      registry,
      locale,
      onEmit: (safeChunk) => onStreamChunk(safeChunk),
    });
    // Emit in sentence-sized chunks so non-numeric text streams cleanly and numeric sentences stay gated
    const parts = trustResult.content.match(/[^.!?\n]+[.!?\n]*/g) || [
      trustResult.content,
    ];
    for (const part of parts) {
      if (signal?.aborted) break;
      gate.push(part);
    }
    gate.flush();
  }

  return {
    content: trustResult.content,
    bindings: trustResult.bindings,
    trust: trustResult.trust,
    recommendation: trustResult.recommendation,
    missingDataPrompt: trustResult.missingDataPrompt,
    piiDetected: piiResult.piiDetected,
    usage: {
      model: modelUsed,
      inputTokens: totalInputTokens,
      outputTokens: totalOutputTokens,
      costUsd: primary.usage?.costUsd || "0.0000",
      latencyMs: totalLatencyMs,
    },
  };
};

export default runAiTurn;
