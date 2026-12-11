import Decimal from "decimal.js";

const D = (v) => new Decimal(String(v));

/**
 * Pure local market saturation scorer (0.0000 to 1.0000) using competitor density,
 * ratings, and review volume. Pure Node.js with decimal.js.
 */
export const computeSaturationIndex = ({ competitors = [] } = {}) => {
  if (!Array.isArray(competitors) || competitors.length === 0) {
    return "0.0000";
  }

  const count = competitors.length;
  // Density component saturates around 20 competitors (weight 0.50)
  const densityScore = Decimal.min(D(count).div(20), D(1));

  // Quality/review moat component (weight 0.50)
  let totalRating = D(0);
  let ratingCount = 0;
  let totalReviews = D(0);

  for (const c of competitors) {
    if (c.rating !== null && c.rating !== undefined && Number.isFinite(Number(c.rating))) {
      totalRating = totalRating.plus(D(c.rating));
      ratingCount += 1;
    }
    if (c.reviewCount && Number(c.reviewCount) > 0) {
      totalReviews = totalReviews.plus(D(c.reviewCount));
    }
  }

  const avgRatingNorm =
    ratingCount > 0 ? totalRating.div(ratingCount).div(5) : D("0.5");
  const avgReviews = totalReviews.div(count);
  const reviewMoat = Decimal.min(avgReviews.div(200), D(1));

  const index = densityScore
    .mul(D("0.50"))
    .plus(avgRatingNorm.mul(D("0.20")))
    .plus(reviewMoat.mul(D("0.30")));

  return Decimal.min(Decimal.max(index, D(0)), D(1)).toFixed(4);
};

export default computeSaturationIndex;
