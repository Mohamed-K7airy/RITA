import Business from "../models/modelBusiness.js";
import Fact from "../models/modelFact.js";
import { toDecimal128 } from "../utils/money.js";
import { getPagination, pageMeta } from "../utils/queryHelpers.js";
import { runInTransaction } from "../utils/withTransaction.js";
import { fail } from "../utils/fail.js";
import { syncFactsToSupabase } from "./integrations/profileSyncClient.js";

const buildFactDoc = ({ organizationId, businessId, item, version, createdBy }) => {
  const doc = {
    organizationId,
    businessId,
    key: item.key,
    unit: item.unit,
    currency: item.unit === "currency" ? item.currency : null,
    provenanceType: item.provenanceType,
    sourceRef: item.sourceRef,
    sourceUrl: item.sourceUrl ?? null,
    computationId: item.computationId ?? null,
    confidence: item.confidence,
    asOf: item.asOf ? new Date(item.asOf) : new Date(),
    version,
    isCurrent: true,
    supersededBy: null,
    createdBy: createdBy ?? null,
  };

  if (item.valueNumber !== undefined && item.valueNumber !== null) {
    doc.valueNumber = toDecimal128(item.valueNumber);
  } else if (item.valueText !== undefined && item.valueText !== null) {
    doc.valueText = item.valueText;
  } else if (item.valueBool !== undefined && item.valueBool !== null) {
    doc.valueBool = item.valueBool;
  }

  return doc;
};

const executeUpsertFacts = async (
  { organizationId, businessId, facts, createdBy },
  session,
) => {
  const seenKeys = new Set();
  for (const item of facts) {
    if (seenKeys.has(item.key)) {
      throw fail(`Duplicate fact key '${item.key}' in the same batch`, 400);
    }
    seenKeys.add(item.key);
  }

  const createdFacts = [];

  for (const item of facts) {
    const existing = await Fact.forTenant(organizationId)
      .findOne({ businessId, key: item.key, isCurrent: true })
      .session(session);

    const nextVersion = existing ? existing.version + 1 : 1;

    if (existing) {
      // Clear isCurrent first so partial unique index unique_current_fact_per_business_key never collides
      existing.isCurrent = false;
      await existing.save({ session });
    }

    const doc = buildFactDoc({
      organizationId,
      businessId,
      item,
      version: nextVersion,
      createdBy,
    });

    const [created] = await Fact.create([doc], { session });

    if (existing) {
      existing.supersededBy = created._id;
      await existing.save({ session });
    }

    createdFacts.push(created.toJSON());
  }

  const updatedBusiness = await Business.forTenant(organizationId)
    .findOneAndUpdate(
      { _id: businessId, isDeleted: false },
      { $inc: { profileVersion: 1 } },
      { new: true, session },
    );

  if (!updatedBusiness) {
    throw fail("Business not found", 404);
  }

  return {
    facts: createdFacts,
    profileVersion: updatedBusiness.profileVersion,
  };
};

export const upsertFacts = async (params, externalSession = null) => {
  const result = externalSession
    ? await executeUpsertFacts(params, externalSession)
    : await runInTransaction((session) => executeUpsertFacts(params, session));
  // Fire-and-forget sync to Supabase/Postgres (Khairy's Living Business Profile)
  if (!externalSession && result?.facts?.length) {
    syncFactsToSupabase(params.businessId, result.facts);
  }
  return result;
};

export const listCurrentFacts = async (
  organizationId,
  businessId,
  query = {},
) => {
  const { page, limit, skip } = getPagination(query, 50, 100);
  const filter = { businessId, isCurrent: true };

  if (query.assumptionsOnly === "true") {
    filter.provenanceType = "estimated";
  } else if (query.provenanceType) {
    filter.provenanceType = query.provenanceType;
  }

  if (query.key) {
    filter.key = String(query.key).trim();
  }

  const [facts, total] = await Promise.all([
    Fact.forTenant(organizationId)
      .find(filter)
      .sort({ key: 1 })
      .skip(skip)
      .limit(limit),
    Fact.forTenant(organizationId).countDocuments(filter),
  ]);

  return {
    facts: facts.map((f) => f.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const getFactHistory = async (organizationId, businessId, key) => {
  const history = await Fact.forTenant(organizationId)
    .find({ businessId, key })
    .sort({ version: -1 });

  if (history.length === 0) {
    throw fail("Fact not found", 404);
  }

  return history.map((f) => f.toJSON());
};
