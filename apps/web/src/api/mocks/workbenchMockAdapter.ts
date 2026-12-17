import type {
  ChannelKey,
  ComputeResponse,
  OptimizeResponse,
  OrModelId,
  SavedScenarioConfig,
  ScenarioPresetId,
  SupportedCurrency,
  WorkbenchScenarioInputs,
} from "@/api/contracts";

const SAVED_SCENARIOS_KEY = "rita.saved_scenarios.v1";

export const DEFAULT_WORKBENCH_INPUTS: WorkbenchScenarioInputs = {
  preset: "base",
  total_budget: 3000,
  weekly_fulfilment_cap: 400,
  cod_return_rate_pct: 22,
  target_net_profit: 16500,
  channels: {
    meta: 1400,
    retarget: 600,
    whatsapp: 400,
    google: 600,
  },
};

export const PRESET_INPUTS: Record<ScenarioPresetId, WorkbenchScenarioInputs> = {
  pessimistic: {
    preset: "pessimistic",
    total_budget: 2400,
    weekly_fulfilment_cap: 320,
    cod_return_rate_pct: 28,
    target_net_profit: 12000,
    channels: { meta: 1200, retarget: 500, whatsapp: 300, google: 400 },
  },
  base: DEFAULT_WORKBENCH_INPUTS,
  optimistic: {
    preset: "optimistic",
    total_budget: 3800,
    weekly_fulfilment_cap: 500,
    cod_return_rate_pct: 14,
    target_net_profit: 21500,
    channels: { meta: 1100, retarget: 1300, whatsapp: 900, google: 500 },
  },
};

/**
 * Isolated mock adapter for POST /api/v1/businesses/{id}/compute (core/engine v2).
 * Returns deterministic contract-shaped responses until backend endpoints are live.
 * Kept strictly isolated from UI components.
 */
export function runMockCompute(
  inputs: WorkbenchScenarioInputs,
  currency: SupportedCurrency,
): ComputeResponse {
  const allocated =
    inputs.channels.meta +
    inputs.channels.retarget +
    inputs.channels.whatsapp +
    inputs.channels.google;

  const presetFactor =
    inputs.preset === "optimistic"
      ? 1.18
      : inputs.preset === "pessimistic"
        ? 0.84
        : 1.0;

  const returnPenalty = Math.max(0.75, 1 - (inputs.cod_return_rate_pct - 15) * 0.012);
  const capFactor = Math.min(1.25, inputs.weekly_fulfilment_cap / 400);
  const budgetFactor = Math.max(0.65, Math.min(1.35, allocated / 3000));

  const revenue = Math.round(48500 * presetFactor * capFactor * budgetFactor * returnPenalty);
  const cogs = Math.round(revenue * 0.36);
  const shippingCod = Math.round(revenue * (0.09 + inputs.cod_return_rate_pct * 0.002));
  const operating = 11800;
  const marketing = Math.round(allocated);
  const expenses = cogs + shippingCod + operating + marketing;
  const netProfit = revenue - expenses;
  const profitMargin = revenue > 0 ? Number((netProfit / revenue).toFixed(3)) : 0;

  const aov = inputs.preset === "optimistic" ? 52.0 : inputs.preset === "pessimistic" ? 43.0 : 46.5;
  const cac = Number(
    Math.max(5.5, 9.8 * (inputs.channels.meta / Math.max(allocated, 1)) * 2.1).toFixed(2),
  );
  const costPerOrder = Number((aov * 0.36 + 5.8 + inputs.cod_return_rate_pct * 0.14).toFixed(2));
  const contributionMargin = Number((aov - costPerOrder - cac).toFixed(2));
  const breakevenCpa = Number(Math.max(4, aov - costPerOrder).toFixed(2));
  const breakevenRoas = Number((aov / Math.max(breakevenCpa, 1)).toFixed(2));

  const baseRev = Math.round(revenue);
  const baseExp = Math.round(expenses);
  const baseNet = baseRev - baseExp;

  return {
    business_id: "biz_77a1",
    currency,
    provenance_type: "computed",
    as_of: new Date().toISOString().slice(0, 10),
    kpis: {
      monthly_revenue: baseRev,
      monthly_expenses: baseExp,
      net_profit: baseNet,
      profit_margin: profitMargin,
    },
    order_economics: {
      aov,
      cac,
      cod_return_rate: Number((inputs.cod_return_rate_pct / 100).toFixed(3)),
      cost_per_order: costPerOrder,
      contribution_margin: contributionMargin,
      breakeven_cpa: breakevenCpa,
      breakeven_roas: breakevenRoas,
    },
    expense_breakdown: [
      { key: "cogs", amount: cogs },
      { key: "operating", amount: operating },
      { key: "shipping_cod", amount: shippingCod },
      { key: "marketing", amount: marketing },
    ],
    monthly_trend: [
      { period: "M1", revenue: Math.round(baseRev * 0.86), expenses: Math.round(baseExp * 0.91), net_profit: Math.round(baseRev * 0.86 - baseExp * 0.91) },
      { period: "M2", revenue: Math.round(baseRev * 0.93), expenses: Math.round(baseExp * 0.95), net_profit: Math.round(baseRev * 0.93 - baseExp * 0.95) },
      { period: "M3", revenue: baseRev, expenses: baseExp, net_profit: baseNet },
      { period: "M4", revenue: Math.round(baseRev * 1.09), expenses: Math.round(baseExp * 1.03), net_profit: Math.round(baseRev * 1.09 - baseExp * 1.03) },
    ],
    scenarios: {
      pessimistic: {
        revenue: Math.round(baseRev * 0.82),
        expenses: Math.round(baseExp * 0.92),
        net_profit: Math.round(baseRev * 0.82 - baseExp * 0.92),
        profit_margin: 0.162,
        roas: 2.3,
      },
      base: {
        revenue: baseRev,
        expenses: baseExp,
        net_profit: baseNet,
        profit_margin: profitMargin,
        roas: 3.1,
      },
      optimistic: {
        revenue: Math.round(baseRev * 1.22),
        expenses: Math.round(baseExp * 1.07),
        net_profit: Math.round(baseRev * 1.22 - baseExp * 1.07),
        profit_margin: 0.348,
        roas: 4.1,
      },
    },
  };
}

/**
 * Isolated mock adapter for POST /api/v1/businesses/{id}/optimize (core/optimization).
 * Models OPTIMAL / RELAXED / INFEASIBLE solver output, shadow prices, and channel splits.
 */
export function runMockOptimize(
  modelId: OrModelId,
  inputs: WorkbenchScenarioInputs,
  computeResult: ComputeResponse,
): OptimizeResponse {
  const totalAllocated =
    inputs.channels.meta +
    inputs.channels.retarget +
    inputs.channels.whatsapp +
    inputs.channels.google;

  const overBudget = totalAllocated > inputs.total_budget;
  const currentProfit = computeResult.kpis.net_profit;

  const upliftByModel: Record<OrModelId, number> = {
    budget_allocation: 19.4,
    pricing_mix: 14.8,
    inventory_cashflow: 11.6,
    sales_capacity: 13.2,
  };

  const upliftPct = upliftByModel[modelId];
  const optimalProfit = Math.round(
    currentProfit > 0
      ? currentProfit * (1 + upliftPct / 100)
      : currentProfit + 2850,
  );

  const isTargetUnreachable = inputs.target_net_profit > optimalProfit;
  const status: OptimizeResponse["status"] = overBudget
    ? "INFEASIBLE"
    : isTargetUnreachable
      ? "RELAXED"
      : "OPTIMAL";

  const budget = inputs.total_budget;
  const optimalSplit: Record<ChannelKey, number> = {
    meta: Math.round(budget * 0.32),
    retarget: Math.round(budget * 0.38),
    whatsapp: Math.round(budget * 0.2),
    google: budget - Math.round(budget * 0.32) - Math.round(budget * 0.38) - Math.round(budget * 0.2),
  };

  const bindingByModel: Record<OrModelId, { en: string; ar: string }> = {
    budget_allocation: {
      en: `Weekly Fulfilment Capacity (${inputs.weekly_fulfilment_cap} orders/wk)`,
      ar: `سقف طاقة التجهيز الأسبوعية (${inputs.weekly_fulfilment_cap} طلب/أسبوع)`,
    },
    pricing_mix: {
      en: `Minimum Gross Margin Floor & ${inputs.cod_return_rate_pct}% COD Return Ceiling`,
      ar: `الحد الأدنى لهامش الربح وسقف مرتجعات COD (${inputs.cod_return_rate_pct}%)`,
    },
    inventory_cashflow: {
      en: "14-Day Working Capital Cashflow & Supplier MOQ",
      ar: "قيد السيولة لـ 14 يومًا والحد الأدنى لطلب المورد (MOQ)",
    },
    sales_capacity: {
      en: "Daily WhatsApp Confirmation Agent Hours",
      ar: "ساعات عمل فريق تأكيد طلبات واتساب يوميًا",
    },
  };

  const shadowByModel: Record<OrModelId, { en: string; ar: string }> = {
    budget_allocation: {
      en: "Adding +50 weekly fulfilment slots unlocks +$1,180/mo in net profit—higher return than adding more cold ad spend.",
      ar: "رفع طاقة التجهيز بمقدار +50 طلبًا أسبوعيًا يضيف +$1,180 شهريًا لصافي الربح—بعائد أعلى من زيادة ميزانية الإعلانات الباردة.",
    },
    pricing_mix: {
      en: "Bundling top-2 SKUs raises contribution margin per parcel by +$4.80 without increasing acquisition CPA.",
      ar: "تجميع أفضل منتجين في باقة يرفع هامش المساهمة لكل طرد بمقدار +$4.80 دون زيادة تكلفة الاكتساب.",
    },
    inventory_cashflow: {
      en: "Reallocating working capital toward top-20% velocity SKUs prevents stockouts worth +$1,640/mo.",
      ar: "توجيه السيولة نحو أسرع 20% من الأصناف حركة يمنع خسائر نفاد مخزون بقيمة +$1,640 شهريًا.",
    },
    sales_capacity: {
      en: "Prioritizing COD confirmations above $46.50 AOV saves +$920/mo in avoided return shipping losses.",
      ar: "منح الأولوية لتأكيد طلبات COD الأعلى من $46.50 يوفر +$920 شهريًا من خسائر الشحن المرتجع.",
    },
  };

  return {
    model_id: modelId,
    status,
    solver_ms: 24,
    provenance_type: "optimized",
    objective_uplift_pct: upliftPct,
    current_net_profit: currentProfit,
    optimal_net_profit: optimalProfit,
    recommended_scenario: "optimistic",
    binding_constraint: bindingByModel[modelId],
    shadow_price_insight: shadowByModel[modelId],
    relaxation_guidance:
      status === "INFEASIBLE"
        ? {
            en: `Channel allocations ($${totalAllocated.toLocaleString()}) exceed available budget ($${budget.toLocaleString()}). Click "Apply OR Optimal Split" or raise the budget cap.`,
            ar: `توزيع القنوات ($${totalAllocated.toLocaleString()}) يتجاوز الميزانية المتاحة ($${budget.toLocaleString()}). اضغط "تطبيق التوزيع الأمثل" أو ارفع سقف الميزانية.`,
          }
        : status === "RELAXED"
          ? {
              en: `Target profit ($${inputs.target_net_profit.toLocaleString()}) exceeds feasible optimum ($${optimalProfit.toLocaleString()}). Lower COD returns below 15% or expand weekly capacity to reach target.`,
              ar: `الربح المستهدف ($${inputs.target_net_profit.toLocaleString()}) يتجاوز الحد الممكن حاليًا ($${optimalProfit.toLocaleString()}). اخفض مرتجعات COD لأقل من 15% أو وسّع الطاقة الأسبوعية.`,
            }
          : undefined,
    allocations: (["meta", "retarget", "whatsapp", "google"] as const).map(
      (channel) => ({
        channel,
        current: inputs.channels[channel],
        optimal: optimalSplit[channel],
      }),
    ),
  };
}

export function loadSavedScenarios(): SavedScenarioConfig[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SAVED_SCENARIOS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedScenarioConfig[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function persistSavedScenarios(list: SavedScenarioConfig[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SAVED_SCENARIOS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}
