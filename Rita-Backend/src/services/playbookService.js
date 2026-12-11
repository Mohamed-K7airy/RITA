import fs from "fs/promises";
import path from "path";
import Playbook from "../models/modelPlaybook.js";
import Business from "../models/modelBusiness.js";
import Fact from "../models/modelFact.js";
import { parsePlaybookYaml } from "../core/playbooks/playbookValidator.js";
import { selectPlaybooks } from "../core/playbooks/playbookSelector.js";
import { getPagination, pageMeta } from "../utils/queryHelpers.js";
import { fail } from "../utils/fail.js";

export const syncPlaybooksFromDir = async (dirPath) => {
  const entries = await fs.readdir(dirPath);
  const yamlFiles = entries.filter(
    (name) => name.endsWith(".yaml") || name.endsWith(".yml"),
  );

  let upserted = 0;

  for (const filename of yamlFiles) {
    const raw = await fs.readFile(path.join(dirPath, filename), "utf8");
    const parsed = parsePlaybookYaml(raw);

    await Playbook.findOneAndUpdate(
      { playbookId: parsed.playbookId, version: parsed.version },
      { $set: parsed },
      { upsert: true, new: true, runValidators: true },
    );
    upserted += 1;
  }

  return { filesScanned: yamlFiles.length, upserted };
};

export const listPlaybooks = async (query = {}) => {
  const { page, limit, skip } = getPagination(query, 20, 100);
  const filter = { isActive: true };
  if (query.niche) filter.niche = query.niche;
  if (query.evidenceStatus) filter.evidenceStatus = query.evidenceStatus;

  const [playbooks, total] = await Promise.all([
    Playbook.find(filter)
      .sort({ playbookId: 1, version: -1 })
      .skip(skip)
      .limit(limit),
    Playbook.countDocuments(filter),
  ]);

  return {
    playbooks: playbooks.map((p) => p.toJSON()),
    ...pageMeta(page, limit, total),
  };
};

export const getPlaybook = async (playbookId, version = null) => {
  const query = { playbookId, isActive: true };
  if (version !== null && version !== undefined) {
    query.version = Number(version);
  }
  const pb = await Playbook.findOne(query).sort({ version: -1 });
  if (!pb) {
    throw fail("Playbook not found", 404);
  }
  return pb.toJSON();
};

export const recommendPlaybooksForBusiness = async (
  organizationId,
  businessId,
  limit = 5,
) => {
  const [business, currentFacts, activePlaybooks] = await Promise.all([
    Business.forTenant(organizationId).findOne({
      _id: businessId,
      isDeleted: false,
    }),
    Fact.forTenant(organizationId)
      .find({ businessId, isCurrent: true })
      .select("key"),
    Playbook.find({ isActive: true }),
  ]);

  if (!business) {
    throw fail("Business not found", 404);
  }

  const recommendations = selectPlaybooks(
    activePlaybooks.map((p) => p.toJSON()),
    {
      niche: business.niche,
      stage: business.stage,
      bottleneck: business.bottleneck,
      channelsUsed: business.channelsUsed || [],
      availableFactKeys: currentFacts.map((f) => f.key),
    },
    { limit },
  );

  return recommendations;
};
