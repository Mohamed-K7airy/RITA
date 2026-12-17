import { create } from "zustand";
import type {
  CompetitorEntry,
  MarketSaturationSummary,
  WeeklyCheckInEntry,
} from "@/api/contracts";
import {
  loadMockCheckIns,
  loadMockCompetitors,
  MOCK_MARKET_SATURATION,
  persistMockCheckIns,
  persistMockCompetitors,
} from "@/api/mocks/trackingMockAdapter";

export type TrackingSubView = "weekly" | "competitors";

interface TrackingState {
  activeSubView: TrackingSubView;
  checkIns: WeeklyCheckInEntry[];
  competitors: CompetitorEntry[];
  marketSaturation: MarketSaturationSummary;

  setActiveSubView: (view: TrackingSubView) => void;
  addCheckIn: (params: {
    week_label: string;
    actual_revenue: number;
    actual_net_profit: number;
    actual_cod_return_rate_pct: number;
    completed_steps_count: number;
    notes: string;
  }) => void;
  addManualCompetitor: (params: {
    name: string;
    rating: number;
    avg_price_index: number;
    delivery_speed_days: number;
    cod_offered: boolean;
    gap_note: string;
  }) => void;
  removeCompetitor: (competitorId: string) => void;
}

export const useTrackingStore = create<TrackingState>((set, get) => ({
  activeSubView: "weekly",
  checkIns: loadMockCheckIns(),
  competitors: loadMockCompetitors(),
  marketSaturation: MOCK_MARKET_SATURATION,

  setActiveSubView: (view) => set({ activeSubView: view }),

  addCheckIn: (params) => {
    const existing = get().checkIns;
    const latest = existing[existing.length - 1];
    const nextEntry: WeeklyCheckInEntry = {
      checkin_id: `chk_${Date.now().toString(36)}`,
      week_label: params.week_label.trim() || `W${existing.length + 1}`,
      date: new Date().toISOString().slice(0, 10),
      expected_revenue: latest ? Math.round(latest.expected_revenue * 1.04) : params.actual_revenue,
      actual_revenue: params.actual_revenue,
      expected_net_profit: latest ? Math.round(latest.expected_net_profit * 1.05) : params.actual_net_profit,
      actual_net_profit: params.actual_net_profit,
      actual_cod_return_rate: Number(
        (params.actual_cod_return_rate_pct / 100).toFixed(3),
      ),
      completed_steps_count: params.completed_steps_count,
      notes: params.notes.trim(),
      provenance_type: "user_data",
    };

    const next = [...existing, nextEntry];
    persistMockCheckIns(next);
    set({ checkIns: next });
  },

  addManualCompetitor: (params) => {
    const nextEntry: CompetitorEntry = {
      competitor_id: `cmp_${Date.now().toString(36)}`,
      name: params.name.trim(),
      source: "manual",
      rating: params.rating,
      review_count: 0,
      avg_price_index: params.avg_price_index,
      delivery_speed_days: params.delivery_speed_days,
      cod_offered: params.cod_offered,
      demand_score: 70,
      gap_insight: {
        en: params.gap_note.trim() || "Manually tracked competitor.",
        ar: params.gap_note.trim() || "منافس مضاف يدويًا للمقارنة.",
      },
      provenance_type: "user_data",
    };

    const next = [...get().competitors, nextEntry];
    persistMockCompetitors(next);
    set({ competitors: next });
  },

  removeCompetitor: (competitorId) => {
    const next = get().competitors.filter(
      (c) => c.competitor_id !== competitorId,
    );
    persistMockCompetitors(next);
    set({ competitors: next });
  },
}));
