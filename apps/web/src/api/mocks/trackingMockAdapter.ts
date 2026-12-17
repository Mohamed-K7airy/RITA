import type {
  CompetitorEntry,
  MarketSaturationSummary,
  WeeklyCheckInEntry,
} from "@/api/contracts";

const CHECKINS_STORAGE_KEY = "rita.weekly_checkins.v1";
const COMPETITORS_STORAGE_KEY = "rita.competitors.v1";

/**
 * Isolated mock adapter for POST /api/v1/businesses/{id}/check-ins (S3-03)
 * and core/research competitor signals (S3-05).
 */
export const INITIAL_MOCK_CHECKINS: WeeklyCheckInEntry[] = [
  {
    checkin_id: "chk_w1",
    week_label: "W1",
    date: "2026-11-24",
    expected_revenue: 10500,
    actual_revenue: 10120,
    expected_net_profit: 1750,
    actual_net_profit: 1620,
    actual_cod_return_rate: 0.24,
    completed_steps_count: 0,
    notes: "Baseline week before WhatsApp COD confirmation rollout.",
    provenance_type: "user_data",
  },
  {
    checkin_id: "chk_w2",
    week_label: "W2",
    date: "2026-12-01",
    expected_revenue: 11200,
    actual_revenue: 11480,
    expected_net_profit: 1920,
    actual_net_profit: 2040,
    actual_cod_return_rate: 0.21,
    completed_steps_count: 1,
    notes: "Started 15-min WhatsApp confirmation for high-AOV COD orders.",
    provenance_type: "user_data",
  },
  {
    checkin_id: "chk_w3",
    week_label: "W3",
    date: "2026-12-08",
    expected_revenue: 11900,
    actual_revenue: 12350,
    expected_net_profit: 2150,
    actual_net_profit: 2390,
    actual_cod_return_rate: 0.185,
    completed_steps_count: 1,
    notes: "Shifted $550 from cold Meta ads into retargeting & WhatsApp.",
    provenance_type: "user_data",
  },
  {
    checkin_id: "chk_w4",
    week_label: "W4",
    date: "2026-12-15",
    expected_revenue: 12400,
    actual_revenue: 12960,
    expected_net_profit: 2350,
    actual_net_profit: 2610,
    actual_cod_return_rate: 0.165,
    completed_steps_count: 2,
    notes: "COD return rate dropped to 16.5%; fulfilment nearing 385 orders/wk.",
    provenance_type: "user_data",
  },
];

export const INITIAL_MOCK_COMPETITORS: CompetitorEntry[] = [
  {
    competitor_id: "cmp_01",
    name: "Cairo Glow Direct",
    source: "google_places",
    rating: 4.3,
    review_count: 412,
    avg_price_index: 108,
    delivery_speed_days: 3,
    cod_offered: true,
    demand_score: 78,
    gap_insight: {
      en: "Higher retail pricing (+8%) and slower 3-day shipping — opportunity to win on faster delivery & bundles.",
      ar: "أسعار أعلى بنسبة (+8%) وشحن أبطأ (3 أيام) — فرصة للتفوق عبر الشحن الأسرع والباقات.",
    },
    provenance_type: "sourced",
  },
  {
    competitor_id: "cmp_02",
    name: "Delta Care Store",
    source: "google_trends",
    rating: 3.9,
    review_count: 195,
    avg_price_index: 94,
    delivery_speed_days: 4,
    cod_offered: true,
    demand_score: 64,
    gap_insight: {
      en: "Aggressive discounting hurts margin and customer support rating (3.9★); no WhatsApp retention flow.",
      ar: "الخصومات الحادة تضعف الهامش وتقييم خدمة العملاء (3.9★) دون متابعة منظمة عبر واتساب.",
    },
    provenance_type: "sourced",
  },
  {
    competitor_id: "cmp_03",
    name: "Oasis Essentials",
    source: "google_places",
    rating: 4.6,
    review_count: 680,
    avg_price_index: 118,
    delivery_speed_days: 2,
    cod_offered: false,
    demand_score: 86,
    gap_insight: {
      en: "Strong prepaid brand loyalty, but does not offer COD — leaves a large cash-preferring segment underserved.",
      ar: "ولاء قوي في الدفع المسبق لكنه لا يوفر الدفع عند الاستلام (COD)، مما يترك شريحة كبيرة غير مخدومة.",
    },
    provenance_type: "sourced",
  },
];

export const MOCK_MARKET_SATURATION: MarketSaturationSummary = {
  saturation_score: 62,
  trend_direction: "rising",
  signal_summary: {
    en: "Moderate-high category competition (62/100) with +14% search demand growth over the last 90 days. Fast COD confirmation & curated bundles remain the clearest differentiation gap.",
    ar: "مستوى تشبّع متوسط إلى مرتفع (62/100) مع نمو طلب البحث بنسبة +14% خلال آخر 90 يومًا. تأكيد COD السريع والباقات هما أوضح فجوة للتميّز.",
  },
  as_of: "2026-12-15",
};

export function loadMockCheckIns(): WeeklyCheckInEntry[] {
  if (typeof window === "undefined") return INITIAL_MOCK_CHECKINS;
  try {
    const raw = window.localStorage.getItem(CHECKINS_STORAGE_KEY);
    if (!raw) return INITIAL_MOCK_CHECKINS;
    const parsed = JSON.parse(raw) as WeeklyCheckInEntry[];
    return Array.isArray(parsed) && parsed.length > 0
      ? parsed
      : INITIAL_MOCK_CHECKINS;
  } catch {
    return INITIAL_MOCK_CHECKINS;
  }
}

export function persistMockCheckIns(entries: WeeklyCheckInEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CHECKINS_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadMockCompetitors(): CompetitorEntry[] {
  if (typeof window === "undefined") return INITIAL_MOCK_COMPETITORS;
  try {
    const raw = window.localStorage.getItem(COMPETITORS_STORAGE_KEY);
    if (!raw) return INITIAL_MOCK_COMPETITORS;
    const parsed = JSON.parse(raw) as CompetitorEntry[];
    return Array.isArray(parsed) && parsed.length > 0
      ? parsed
      : INITIAL_MOCK_COMPETITORS;
  } catch {
    return INITIAL_MOCK_COMPETITORS;
  }
}

export function persistMockCompetitors(entries: CompetitorEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      COMPETITORS_STORAGE_KEY,
      JSON.stringify(entries),
    );
  } catch {
    // Ignore storage quota errors
  }
}
