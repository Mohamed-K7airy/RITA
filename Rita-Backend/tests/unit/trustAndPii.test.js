import { describe, expect, it } from "vitest";
import { filterPii } from "../../src/core/pii/piiFilter.js";
import { buildNumberRegistry } from "../../src/core/trust/numberRegistry.js";
import { bindAndVerifyText } from "../../src/core/trust/binderAndVerifier.js";
import { verifyAndEnforceTrust } from "../../src/core/trust/repairPolicy.js";
import { createStreamingTrustGate } from "../../src/core/trust/streamGate.js";
import { createLlmGateway } from "../../src/core/ai/gateway/index.js";

describe("Phase 6 Unit Tests: PII Filter, Trust Policy (Q1), StreamGate & LLM Gateway", () => {
  describe("filterPii", () => {
    it("redacts emails, MENA phones, IBANs, and known names while keeping financial numbers and dates", () => {
      const res = filterPii(
        "Contact Ahmed Store at owner@store.eg or +201012345678 on 2026-06-10. AOV is 450.50 EGP.",
        { knownNames: ["Ahmed Store"] },
      );

      expect(res.piiDetected).toBe(true);
      expect(res.sanitizedText).toContain("[REDACTED_NAME]");
      expect(res.sanitizedText).toContain("[REDACTED_EMAIL]");
      expect(res.sanitizedText).toContain("[REDACTED_PHONE]");
      expect(res.sanitizedText).toContain("2026-06-10");
      expect(res.sanitizedText).toContain("450.50");
      expect(res.sanitizedText).not.toContain("owner@store.eg");
      expect(res.sanitizedText).not.toContain("01012345678");
    });
  });

  describe("NumberRegistry, Placeholder Binding & Arabic-Indic normalization", () => {
    const registry = buildNumberRegistry({
      facts: [
        {
          _id: "507f1f77bcf86cd799439011",
          key: "avg_order_value",
          valueNumber: "450.50",
          unit: "currency",
          currency: "EGP",
          provenanceType: "user_data",
        },
        {
          _id: "507f1f77bcf86cd799439012",
          key: "return_rate",
          valueNumber: "0.20",
          unit: "ratio",
          provenanceType: "estimated",
        },
      ],
      userMessage: "Our weekly target is 120 orders.",
    });

    it("binds [[n:...]] placeholders, allows step numbers/dates/Arabic-Indic verified numbers, and flags unverified ones", () => {
      const clean = bindAndVerifyText({
        text: "Step 1: On 2026-06-10 your AOV is [[n:n1]] and return rate is [[n:n2]]. Target 120 orders.",
        registry,
        locale: "en",
      });
      expect(clean.totalUnverified).toBe(0);
      expect(clean.usedBindings).toHaveLength(2);
      expect(clean.boundText).toContain("450.5");
      expect(clean.boundText).toContain("20.00%");

      // Arabic-Indic verified number ٤٥٠٫٥٠ matches 450.50, while ٩٩٩٩٩ is unverified
      const arabic = bindAndVerifyText({
        text: "الخطوة 1: متوسط الطلب ٤٥٠٫٥٠ لكن التوقع غير الموثق هو ٩٩٩٩٩.",
        registry,
        locale: "ar",
      });
      expect(arabic.unverifiedNumbers).toEqual(["٩٩٩٩٩"]);
    });
  });

  describe("verifyAndEnforceTrust (Bounded Repair + Masking + Structured Gate)", () => {
    const registry = buildNumberRegistry({
      facts: [
        {
          _id: "507f1f77bcf86cd799439011",
          key: "monthly_profit",
          valueNumber: "82000",
          unit: "currency",
          currency: "EGP",
          provenanceType: "computed",
        },
      ],
    });

    it("repairs unverified number within TRUST_MAX_REPAIRS=1 -> state: verified", async () => {
      let repairCalls = 0;
      const result = await verifyAndEnforceTrust({
        initialText: "Your profit is [[n:n1]] and projected uplift is 77777.",
        registry,
        locale: "en",
        maxRepairs: 1,
        repairFn: async ({ rejectedNumbers }) => {
          repairCalls += 1;
          expect(rejectedNumbers).toContain("77777");
          return "Your verified profit is [[n:n1]].";
        },
      });

      expect(repairCalls).toBe(1);
      expect(result.trust.state).toBe("verified");
      expect(result.trust.repairAttempts).toBe(1);
      expect(result.content).not.toContain("77777");
    });

    it("masks persistent unverified numbers after maxRepairs without looping -> state: partial", async () => {
      let repairCalls = 0;
      const result = await verifyAndEnforceTrust({
        initialText: "ربحك [[n:n1]] والرقم المخترع 88888.",
        registry,
        locale: "ar",
        maxRepairs: 1,
        repairFn: async () => {
          repairCalls += 1;
          return "ربحك [[n:n1]] والرقم المخترع ما زال 88888.";
        },
      });

      expect(repairCalls).toBe(1);
      expect(result.trust.state).toBe("partial");
      expect(result.trust.masked).toBe(1);
      expect(result.content).toContain("[غير موثق]");
      expect(result.content).not.toContain("88888");
    });

    it("blocks primary structured recommendation if it still holds unverified numbers -> state: unverified", async () => {
      const result = await verifyAndEnforceTrust({
        initialText: "Profit is [[n:n1]].",
        structuredRecommendation: { action: "Increase budget to 55555" },
        registry,
        locale: "en",
        maxRepairs: 1,
        repairFn: async () => ({
          text: "Profit is [[n:n1]].",
          structuredRecommendation: { action: "Still 55555" },
        }),
      });

      expect(result.trust.state).toBe("unverified");
      expect(result.recommendation).toBeNull();
      expect(result.missingDataPrompt).toBe(true);
      expect(result.content).not.toContain("55555");
    });
  });

  describe("Streaming Trust Gate (Architecture §4 #5)", () => {
    it("streams non-numeric text immediately and holds/masks numeric sentences before emission", () => {
      const registry = buildNumberRegistry({
        facts: [
          {
            _id: "507f1f77bcf86cd799439011",
            key: "aov",
            valueNumber: "500",
            unit: "currency",
            currency: "USD",
            provenanceType: "user_data",
          },
        ],
      });

      const emitted = [];
      const gate = createStreamingTrustGate({
        registry,
        locale: "en",
        onEmit: (chunk) => emitted.push(chunk),
      });

      gate.push("Hello founder! ");
      expect(emitted).toEqual(["Hello founder! "]);

      // Partial numeric sentence must be held until boundary
      gate.push("Your AOV is [[n:n1]] and fake ");
      expect(emitted).toHaveLength(1);

      gate.push("number is 98765.");
      gate.flush();

      const full = emitted.join("");
      expect(full).toContain("500");
      expect(full).toContain("[unverified]");
      expect(full).not.toContain("98765");
    });
  });

  describe("Multi-Provider LLM Gateway (Q3)", () => {
    it("dispatches OpenAI, Anthropic, and Gemini payloads cleanly through adapter interface", async () => {
      const openaiGw = createLlmGateway({
        provider: "openai",
        openaiApiKey: "sk-test",
        fetchFn: async () =>
          new Response(
            JSON.stringify({
              model: "gpt-4o-mini",
              choices: [{ message: { content: "OpenAI ok" } }],
              usage: { prompt_tokens: 10, completion_tokens: 5 },
            }),
            { status: 200 },
          ),
      });
      const oRes = await openaiGw.generate({
        systemPrompt: "sys",
        messages: [{ role: "user", content: "hi" }],
      });
      expect(oRes.text).toBe("OpenAI ok");

      const anthropicGw = createLlmGateway({
        provider: "anthropic",
        anthropicApiKey: "ant-test",
        fetchFn: async () =>
          new Response(
            JSON.stringify({
              model: "claude-3-5-sonnet-latest",
              content: [{ type: "text", text: "Claude ok" }],
              usage: { input_tokens: 12, output_tokens: 6 },
            }),
            { status: 200 },
          ),
      });
      const aRes = await anthropicGw.generate({
        systemPrompt: "sys",
        messages: [{ role: "user", content: "hi" }],
      });
      expect(aRes.text).toBe("Claude ok");

      const geminiGw = createLlmGateway({
        provider: "gemini",
        geminiApiKey: "gem-test",
        fetchFn: async () =>
          new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: "Gemini ok" }] } }],
              usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 4 },
            }),
            { status: 200 },
          ),
      });
      const gRes = await geminiGw.generate({
        systemPrompt: "sys",
        messages: [{ role: "user", content: "hi" }],
      });
      expect(gRes.text).toBe("Gemini ok");
    });
  });
});
