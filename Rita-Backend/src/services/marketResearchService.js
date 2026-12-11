import MarketSignal from "../models/modelMarketSignal.js";
import { computeSaturationIndex } from "../core/research/saturationScorer.js";
import { searchPlacesCompetitors } from "./integrations/placesClient.js";
import { toDecimal128 } from "../utils/money.js";
import { getPagination, pageMeta } from "../utils/queryHelpers.js";
import { fail } from "../utils/fail.js";

const DEFAULT_SIGNAL_TTL_DAYS = 7; // Short TTL (A-14)
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const recordMarketSignal = async ({
  organizationId,
  businessId,
  payload,
  placesFetcher = searchPlacesCompetitors,
}) => {
  // Q4: Google Trends API integration is postponed in MVP; manual entry supported
  if (payload.source === "google_trends") {
    throw fail(
      "Automated Google Trends integration is deferred in MVP; use source='manual' with trendSeries instead",
      400,
    );
  }

  let competitors = payload.competitors || [];
  if (payload.source === "google_places" && competitors.length === 0) {
    try {
      competitors = await placesFetcher({ query: payload.query });
    } catch (err) {
      throw fail(`Failed to fetch Google Places data: ${err.message}`, 502);
    }
  }

  const saturationIndex = computeSaturationIndex({ competitors });
  const now = new Date();
  const expiresAt = new Date(now.getTime() + DEFAULT_SIGNAL_TTL_DAYS * MS_PER_DAY);

  const signal = await MarketSignal.forTenant(organizationId).create({
    businessId,
    source: payload.source,
    query: payload.query,
    geo: payload.geo ?? undefined,
    competitors,
    trendSeries: payload.trendSeries ?? null,
    saturationIndex: toDecimal128(saturationIndex),
    fetchedAt: now,
    expiresAt,
  });

  return signal.toJSON();
};

export const listMarketSignals = async (
  organizationId,
  businessId,
  query = {},
) => {
  const { page, limit, skip } = getPagination(query, 20, 100);
  const filter = { businessId };
  if (query.source) filter.source = query.source;

  const [signals, total] = await Promise.all([
    MarketSignal.forTenant(organizationId)
      .find(filter)
      .sort({ fetchedAt: -1 })
      .skip(skip)
      .limit(limit),
    MarketSignal.forTenant(organizationId).countDocuments(filter),
  ]);

  return {
    signals: signals.map((s) => s.toJSON()),
    ...pageMeta(page, limit, total),
  };
};
