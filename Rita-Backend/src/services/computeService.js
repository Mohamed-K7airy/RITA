import Computation from "../models/modelComputation.js";
import Fact from "../models/modelFact.js";
import Product from "../models/modelProduct.js";
import MarketingChannel from "../models/modelMarketingChannel.js";
import CostItem from "../models/modelCostItem.js";
import {
  ENGINE_VERSION,
  runFinancialModel,
} from "../core/engine/index.js";
import { buildOrInputs } from "../core/orBridge/mappers.js";
import { validateOrResponse } from "../core/orBridge/responseValidators.js";
import defaultOrClient, { OrClientError } from "./integrations/orClient.js";
import { upsertFacts } from "./factService.js";
import { canonicalJson } from "../utils/canonicalJson.js";
import { generateUuid, sha256 } from "../utils/hash.js";
import { toDecimal128 } from "../utils/money.js";
import { getPagination, pageMeta } from "../utils/queryHelpers.js";
import { runInTransaction } from "../utils/withTransaction.js";
import { fail } from "../utils/fail.js";

// ─── Helpers ───

const computeInputHash = (payload) => sha256(canonicalJson(payload));

const findCachedComputation = async ({
  organizationId,
  businessId,
  model,
  inputHash,
}) =>
  Computation.forTenant(organizationId)
    .findOne({ businessId, model, inputHash, status: "completed" })
    .sort({ createdAt: -1 });

const extractOptimizedFacts = ({ model, response, currency = "USD" }) => {
  const facts = [];
  if (response.objective?.optimal) {
    facts.push({
      key: `${model}_optimal_objective`,
      valueNumber: response.objective.optimal,
      unit: "currency",
      currency,
    });
  }
  if (response.objective?.upliftPct) {
    facts.push({
      key: `${model}_uplift_pct`,
      valueNumber: response.objective.upliftPct,
      unit: "percent",
    });
  }
  return facts;
};

// ─── Financial Engine (Inline Pure Node.js) ───

export const runEngineComputation = async ({
  organizationId,
  businessId,
  model,
  inputs,
  useCache = true,
  persistDerivedFacts = true,
  userId = null,
}) => {
  const inputSnapshot = { model, inputs };
  const inputHash = computeInputHash({
    kind: "engine",
    model,
    engineVersion: ENGINE_VERSION,
    inputs,
  });

  if (useCache) {
    const cached = await findCachedComputation({
      organizationId,
      businessId,
      model,
      inputHash,
    });
    if (cached) {
      return { computation: cached.toJSON(), derivedFacts: [], cached: true };
    }
  }

  const startedAt = Date.now();
  let output;
  try {
    output = runFinancialModel(model, inputs);
  } catch (err) {
    throw fail(err.message, 400);
  }
  const solveTimeMs = Date.now() - startedAt;

  const result = await runInTransaction(async (session) => {
    const [computation] = await Computation.create(
      [
        {
          organizationId,
          businessId,
          kind: "engine",
          model,
          modelVersion: ENGINE_VERSION,
          inputSnapshot,
          inputHash,
          status: "completed",
          solverStatus: null,
          output,
          solveTimeMs,
          createdBy: userId,
        },
      ],
      { session },
    );

    let persistedFacts = [];
    if (
      persistDerivedFacts &&
      Array.isArray(output.derivedFacts) &&
      output.derivedFacts.length > 0
    ) {
      const factItems = output.derivedFacts.map((df) => ({
        key: df.key,
        valueNumber: df.valueNumber,
        unit: df.unit,
        currency: df.currency ?? null,
        provenanceType: "computed",
        sourceRef: `engine:${model}@${ENGINE_VERSION}`,
        computationId: String(computation._id),
        confidence: 1,
      }));
      const upserted = await upsertFacts(
        {
          organizationId,
          businessId,
          facts: factItems,
          createdBy: userId,
        },
        session,
      );
      persistedFacts = upserted.facts;
    }

    return {
      computation: computation.toJSON(),
      derivedFacts: persistedFacts,
      cached: false,
    };
  });

  return result;
};

// ─── External Python OR Bridge (Inline HTTP + Contract & Constraint Verification) ───

export const runOptimization = async ({
  organizationId,
  businessId,
  businessCurrency = "USD",
  model,
  overrides = {},
  options = {},
  useCache = true,
  persistDerivedFacts = true,
  userId = null,
  orClient = defaultOrClient,
}) => {
  const [facts, products, channels, costItems] = await Promise.all([
    Fact.forTenant(organizationId).find({ businessId, isCurrent: true }),
    Product.forTenant(organizationId).find({
      businessId,
      isDeleted: false,
      isActive: true,
    }),
    MarketingChannel.forTenant(organizationId).find({
      businessId,
      isActive: true,
    }),
    CostItem.forTenant(organizationId).find({ businessId }),
  ]);

  let anonymizedInputs;
  try {
    anonymizedInputs = buildOrInputs(model, {
      facts: facts.map((f) => f.toJSON()),
      products: products.map((p) => p.toJSON()),
      channels: channels.map((c) => c.toJSON()),
      costItems: costItems.map((ci) => ci.toJSON()),
      overrides,
    });
  } catch (err) {
    throw fail(err.message, 400);
  }

  const inputSnapshot = {
    model,
    anonymizedInputs,
    factsUsed: facts.map((f) => ({
      factId: String(f._id),
      key: f.key,
      version: f.version,
      value: f.toJSON().valueNumber ?? f.valueText ?? f.valueBool,
    })),
    channelIds: channels.map((c) => String(c._id)),
    productIds: products.map((p) => String(p._id)),
  };

  const inputHash = computeInputHash({
    kind: "optimization",
    model,
    inputs: anonymizedInputs,
    options,
  });

  if (useCache) {
    const cached = await findCachedComputation({
      organizationId,
      businessId,
      model,
      inputHash,
    });
    if (cached) {
      return { computation: cached.toJSON(), derivedFacts: [], cached: true };
    }
  }

  const requestId = generateUuid();
  let rawResponse;
  try {
    rawResponse = await orClient.postOptimize({
      requestId,
      model,
      inputs: anonymizedInputs,
      options,
    });
  } catch (err) {
    // Transport / service failure -> persist failed computation with ZERO derived facts
    const code = err instanceof OrClientError ? err.code : "OR_ERROR";
    const statusCode = err instanceof OrClientError ? err.statusCode : 502;
    await Computation.forTenant(organizationId).create({
      businessId,
      kind: "optimization",
      model,
      modelVersion: "unknown",
      inputSnapshot,
      inputHash,
      status: "failed",
      solverStatus: code === "OR_TIMEOUT" ? "TIMEOUT" : "ERROR",
      error: { code, message: err.message },
      createdBy: userId,
    });
    throw fail(err.message, statusCode);
  }

  // Two-stage verification: Zod contract + independent decimal.js constraint verification
  const verification = validateOrResponse({
    model,
    expectedRequestId: requestId,
    inputs: anonymizedInputs,
    rawResponse,
  });

  if (!verification.ok) {
    // Architecture §3: CONTRACT_VIOLATION -> NEVER save as a valid computation
    throw fail("Optimization service response failed contract verification", 502, {
      code: verification.code,
      violations: verification.violations,
    });
  }

  const verified = verification.data;
  const objective = verified.objective
    ? {
        current: toDecimal128(verified.objective.current),
        optimal: toDecimal128(verified.objective.optimal),
        upliftPct: toDecimal128(verified.objective.upliftPct),
      }
    : null;

  const bindingConstraints = (verified.shadowPrices || []).map((sp) => ({
    name: sp.constraint,
    shadowPrice: toDecimal128(sp.value),
  }));

  const isFeasibleSolution =
    verified.status === "OPTIMAL" ||
    verified.status === "FEASIBLE" ||
    verified.status === "RELAXED";

  const result = await runInTransaction(async (session) => {
    const [computation] = await Computation.create(
      [
        {
          organizationId,
          businessId,
          kind: "optimization",
          model,
          modelVersion: verified.modelVersion,
          inputSnapshot,
          inputHash,
          status: verified.status === "ERROR" ? "failed" : "completed",
          solverStatus: verified.status,
          output: verified.solution,
          objective,
          bindingConstraints,
          relaxation: verified.relaxation,
          solveTimeMs: verified.diagnostics?.solveTimeMs ?? null,
          error:
            verified.errors && verified.errors.length > 0
              ? verified.errors[0]
              : null,
          createdBy: userId,
        },
      ],
      { session },
    );

    let persistedFacts = [];
    if (persistDerivedFacts && isFeasibleSolution) {
      const derived = extractOptimizedFacts({
        model,
        response: verified,
        currency: businessCurrency,
      });
      if (derived.length > 0) {
        const factItems = derived.map((df) => ({
          key: df.key,
          valueNumber: df.valueNumber,
          unit: df.unit,
          currency: df.currency ?? null,
          provenanceType: "optimized",
          sourceRef: `optimization:${model}@${verified.modelVersion}`,
          computationId: String(computation._id),
          confidence: 1,
        }));
        const upserted = await upsertFacts(
          {
            organizationId,
            businessId,
            facts: factItems,
            createdBy: userId,
          },
          session,
        );
        persistedFacts = upserted.facts;
      }
    }

    return {
      computation: computation.toJSON(),
      derivedFacts: persistedFacts,
      cached: false,
    };
  });

  return result;
};

// ─── Read Computations ───

export const listComputations = async (
  organizationId,
  businessId,
  query = {},
) => {
  const { page, limit, skip } = getPagination(query, 20, 100);
  const filter = { businessId };
  if (query.kind) filter.kind = query.kind;
  if (query.model) filter.model = query.model;
  if (query.status) filter.status = query.status;

  const [computations, total] = await Promise.all([
    Computation.forTenant(organizationId)
      .find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Computation.forTenant(organizationId).countDocuments(filter),
  ]);

  return {
    computations: computations.map((c) => c.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const getComputation = async (
  organizationId,
  businessId,
  computationId,
) => {
  const comp = await Computation.forTenant(organizationId).findOne({
    _id: computationId,
    businessId,
  });
  if (!comp) {
    throw fail("Computation not found", 404);
  }
  return comp.toJSON();
};
