const EVIDENCE_WEIGHT = Object.freeze({
  field_tested: 15,
  expert_reviewed: 8,
  experimental: 2,
});

/**
 * Pure deterministic playbook matcher & ranker (no DB/Express dependencies).
 */
export const selectPlaybooks = (playbooks, context = {}, options = {}) => {
  const {
    niche = null,
    stage = null,
    bottleneck = null,
    channelsUsed = [],
    availableFactKeys = [],
  } = context;
  const { limit = 5 } = options;

  const channelSet = new Set(channelsUsed.map((c) => String(c).toLowerCase()));
  const factSet = new Set(availableFactKeys.map(String));

  const scored = [];

  for (const pb of playbooks) {
    if (pb.isActive === false) continue;

    // Niche filter: must match business niche if provided (or "other")
    if (niche && Array.isArray(pb.niche) && !pb.niche.includes(niche)) {
      continue;
    }

    let score = 0;
    const matchedCriteria = [];

    if (niche && pb.niche?.includes(niche)) {
      score += 30;
      matchedCriteria.push("niche");
    }

    const stages = pb.when?.stage || [];
    if (stage && stages.includes(stage)) {
      score += 20;
      matchedCriteria.push("stage");
    }

    const bottlenecks = pb.when?.bottleneck || [];
    if (bottleneck && bottlenecks.includes(bottleneck)) {
      score += 40;
      matchedCriteria.push("bottleneck");
    }

    const pbChannels = pb.when?.channels || [];
    const matchedChannels = pbChannels.filter((c) =>
      channelSet.has(String(c).toLowerCase()),
    );
    if (matchedChannels.length > 0) {
      score += Math.min(matchedChannels.length * 10, 20);
      matchedCriteria.push("channels");
    }

    const requiredFacts = pb.requiredFacts || [];
    const missingFacts = requiredFacts.filter((k) => !factSet.has(k));
    if (requiredFacts.length > 0 && missingFacts.length === 0) {
      score += 10;
      matchedCriteria.push("facts_ready");
    }

    score += EVIDENCE_WEIGHT[pb.evidenceStatus] ?? 0;

    scored.push({
      playbook: pb,
      score,
      matchedCriteria,
      missingFacts,
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return String(a.playbook.playbookId).localeCompare(
      String(b.playbook.playbookId),
    );
  });

  return scored.slice(0, limit);
};

export default selectPlaybooks;
