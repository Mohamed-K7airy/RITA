/**
 * RITA Live Presentation Controller (`app.js`)
 * Connects the 3D Isometric Simulator directly to Rita's REAL Python FastAPI backend:
 *   1. GET  /api/health                                  -> Live status & 7-agent roster
 *   2. POST /api/game-theory/multi-follower-stackelberg  -> REAL SciPy HiGHS Backward Induction + LP Minimax
 *   3. POST /api/game-theory/stackelberg                 -> REAL Stackelberg vs Bertrand-Nash Pricing
 *   4. POST /api/sessions/{session_id}/stream            -> REAL 7-Agent Typed SSE Stream lighting up 3D blocks!
 * Gracefully falls back to offline simulation if opened directly via file:// without server.py.
 */
(function () {
  "use strict";

  const AGENT_PROFILES = {
    user: {
      title: "صاحب البيزنس · User & Data",
      badge: "INPUT",
      badgeClass: "nb-tag",
      desc: "يرسل استفساره بالعربي أو الإنجليزي لتبدأ دورة التحليل متعددة الوكلاء مع حفظ الحالة في الذاكرة.",
      tools: ["POST /api/sessions/{id}/stream", "Business Facts", "Live SSE"],
    },
    supervisor: {
      title: "Supervisor · المشرف القائد (ريتا)",
      badge: "STACKELBERG LEADER",
      badgeClass: "nb-tag nb-tag--yellow",
      desc: "قائد الفريق في نموذج Single-Leader Multi-Follower Stackelberg: يلتزم بالسياسة الاستراتيجية أولاً، يفوّض المتخصصين بالتوازي، ويمنع أي حسابات ذهنية.",
      tools: ["delegate_to_agent", "coordinate_team_stackelberg", "ask_user", "[[slot_id]]"],
    },
    diagnostic: {
      title: "Diagnostic · وكيل التشخيص",
      badge: "MUTATING STAGE 1",
      badgeClass: "nb-tag",
      desc: "يستخرج حقائق البيزنس القانونية (Canonical Facts) بمصدر موثّق، يحفظها في الملف الحي للشركة، ويفحص جاهزية البيانات قبل التشغيل.",
      tools: ["save_business_facts", "get_profile_details", "check_readiness"],
    },
    data_analyst: {
      title: "Data Analyst · محلل البيانات",
      badge: "FOLLOWER #1",
      badgeClass: "nb-tag nb-tag--teal",
      desc: "يحسب اقتصاديات الوحدة الحتمية (Unit Economics) ويحلّل ملفات CSV/Excel باستخدام Polars لحساب AOV ومعدل المرتجعات وهامش كل SKU.",
      tools: ["compute_unit_economics", "analyze_sales_file", "Polars Engine"],
    },
    or_strategist: {
      title: "OR Strategist · استراتيجي بحوث العمليات",
      badge: "FOLLOWER #2",
      badgeClass: "nb-tag nb-tag--periwinkle",
      desc: "يحل نماذج البرمجة الخطية والمختلطة (LP/MILP) في أقل من ثانيتين لحساب التوزيع الأمثل للميزانية والمنتجات وShadow Prices وتخفيف القيود.",
      tools: ["run_optimization", "compare_scenarios", "SciPy HiGHS", "OR-Tools"],
    },
    competitor_strategist: {
      title: "Competitor Strategist · استراتيجي المنافسين",
      badge: "FOLLOWER #3",
      badgeClass: "nb-tag nb-tag--pink",
      desc: "يشغّل محرك التسعير التنافسي Stackelberg Price Leadership مقابل Bertrand-Nash المتزامن ليحسب ميزة المبادرة الأولى وقيمة استباق رد فعل المنافس.",
      tools: ["simulate_competitor_response", "Stackelberg Solver", "Bertrand-Nash"],
    },
    research_playbook: {
      title: "Research & Playbook · الأبحاث والخطط",
      badge: "FOLLOWER #4",
      badgeClass: "nb-tag nb-tag--yellow",
      desc: "يختار من 15 Playbook ثنائية اللغة مفلترة بقيود صارمة (تسأل بدل التخمين) مع باحث سوقي مؤرّخ بـ 3–5 مصادر موثّقة.",
      tools: ["find_playbooks", "get_market_research", "15 Bilingual Playbooks"],
    },
    critic: {
      title: "Critic Agent · بوابة المراجعة والأمان",
      badge: "LP MINIMAX GATE",
      badgeClass: "nb-tag nb-tag--pink",
      desc: "الوكيل السابع: فحص رقمي حتمي لكل [[slot_id]] + مطابقة قيود OR + اختبار أمان Exact LP Minimax ضد أسوأ 4 صدمات سوقية + مراجعة لغوية واستراتيجية.",
      tools: ["TrustVerifier", "solve_minimax_lp (HiGHS)", "LLM Reflection"],
    },
  };

  const STARTUP_PROMPTS = {
    startup_fashion:
      "إحنا براند ملابس أونلاين مصري (E-commerce) — كل أرقامنا مكتملة وموثّقة في الملف الحي للشركة: متوسط سعر الطلب 650 جنيه، تكلفة التصنيع (COGS) 230 جنيه، الشحن 60 جنيه، رسوم COD 10 جنيه، خسارة شحن المرتجع 60 جنيه، 420 طلب شهرياً بطاقة شحن 700 طلب، المصاريف الثابتة 25,000 جنيه، السيولة المتاحة 150,000 جنيه، ميزانية الإعلانات 40,000 جنيه، مرتجعات COD وصلت 22%، والمنافس نزل سعره لـ 590 جنيه (مرونة الطلب -1.5 ومرونة المنافس 0.5). فوّض الوكلاء بالتوازي الآن عبر delegate_to_agent لكل من data_analyst لحساب اقتصاديات الوحدة وcompetitor_strategist لمحاكاة التسعير التنافسي Stackelberg مقابل Bertrand-Nash وresearch_playbook للخطط التنفيذية، ثم شغّل coordinate_team_stackelberg لتنسيق الفريق بـ Backward Induction وLP Minimax، وأصدر التقرير التنفيذي الكامل بالعربية باستخدام رموز [[slot_id]] الموثّقة فقط وبنقاط غير مرقمة بدون أسئلة إضافية.",
    startup_cod:
      "متجرنا الإلكتروني في مصر يعاني من أزمة مرتجعات وسيولة — كل الأرقام مكتملة وموثّقة في الملف الحي للشركة: متوسط سعر الطلب 520 جنيه، تكلفة التصنيع (COGS) 200 جنيه، الشحن 60 جنيه، رسوم COD 15 جنيه، خسارة شحن المرتجع 60 جنيه، 310 طلب شهرياً بطاقة شحن 500 طلب، المصاريف الثابتة 20,000 جنيه، السيولة المتاحة 75,000 جنيه فقط، ميزانية الإعلانات 32,000 جنيه، مرتجعات COD قفزت لـ 38%، وسعر المنافس 510 جنيه (مرونة الطلب -1.5 ومرونة المنافس 0.5). فوّض الوكلاء بالتوازي الآن عبر delegate_to_agent لكل من data_analyst لحساب اقتصاديات الوحدة وcompetitor_strategist لتسعير Stackelberg وresearch_playbook لخطط خفض المرتجعات، ثم شغّل coordinate_team_stackelberg لحماية السيولة بـ Backward Induction وLP Minimax، وأصدر التقرير التنفيذي الكامل بالعربية باستخدام رموز [[slot_id]] الموثّقة فقط وبنقاط غير مرقمة بدون أسئلة إضافية.",
    startup_full:
      "شركة ناشئة لبيع مستحضرات عناية طبيعية في مصر — كل الأرقام مكتملة وموثّقة في الملف الحي للشركة: متوسط سعر الطلب 850 جنيه، تكلفة التصنيع (COGS) 280 جنيه، الشحن 60 جنيه، رسوم COD 15 جنيه، خسارة شحن المرتجع 60 جنيه، 800 طلب شهرياً بطاقة شحن 1,200 طلب، المصاريف الثابتة 45,000 جنيه، السيولة المتاحة 300,000 جنيه، ميزانية الإعلانات 95,000 جنيه، مرتجعات COD 14%، والمنافس الرئيسي بيبيع بـ 820 جنيه (مرونة الطلب -1.5 ومرونة المنافس 0.5). فوّض الوكلاء بالتوازي الآن عبر delegate_to_agent لكل من data_analyst وor_strategist وcompetitor_strategist وresearch_playbook، ثم شغّل coordinate_team_stackelberg لتنسيق الفريق بـ Multi-Follower Stackelberg وCritic LP Minimax، وأصدر التقرير التنفيذي الكامل بالعربية باستخدام رموز [[slot_id]] الموثّقة فقط وبنقاط غير مرقمة بدون أسئلة إضافية.",
  };

  const PRESET_EXTRA_FACTS = {
    pricing_war: {
      shipping_cost_per_order: 60,
      cod_fee_per_order: 10,
      return_shipping_loss: 60,
      fixed_monthly_costs: 25000,
      available_working_capital: 150000,
      monthly_fulfilment_capacity: 700,
    },
    cod_crisis: {
      shipping_cost_per_order: 60,
      cod_fee_per_order: 15,
      return_shipping_loss: 60,
      fixed_monthly_costs: 20000,
      available_working_capital: 75000,
      monthly_fulfilment_capacity: 500,
    },
    scale_or: {
      shipping_cost_per_order: 60,
      cod_fee_per_order: 15,
      return_shipping_loss: 60,
      fixed_monthly_costs: 45000,
      available_working_capital: 300000,
      monthly_fulfilment_capacity: 1200,
    },
  };

  const MATH_PRESETS = {
    pricing_war: { aov: 650, cost: 290, orders: 420, ads: 40000, cod: 22, comp: 590 },
    scale_or: { aov: 850, cost: 340, orders: 800, ads: 95000, cod: 14, comp: 820 },
    cod_crisis: { aov: 520, cost: 260, orders: 310, ads: 32000, cod: 38, comp: 510 },
  };

  const POLICY_LABELS_AR = {
    balanced_scale: "توسّع متوازن (balanced_scale)",
    aggressive_growth: "نمو هجومي سريع (aggressive_growth)",
    cash_protection: "حماية السيولة (cash_protection)",
    price_defense: "دفاع سعري استباقي (price_defense)",
  };

  const ROLE_LABELS_AR = {
    supervisor: "المشرف القائد",
    diagnostic: "وكيل التشخيص",
    data_analyst: "محلل البيانات",
    or_strategist: "استراتيجي OR",
    competitor_strategist: "استراتيجي المنافسين",
    research_playbook: "الأبحاث والخطط",
    critic: "الناقد (Critic)",
  };

  const state = {
    apiConnected: false,
    agentMode: "offline",
    sessionId: `defense_${Date.now().toString(36)}`,
    isStreaming: false,
    selectedAgent: "supervisor",
    selectedBranchPolicy: "optimal",
    tieBreaking: "pessimistic",
    activeMathPreset: "pricing_war",
    lastCoordResult: null,
    lastPricingResult: null,
  };

  function buildProfileFactsPayload() {
    const inp = readMathInputs();
    const extra = PRESET_EXTRA_FACTS[state.activeMathPreset] || PRESET_EXTRA_FACTS.pricing_war;
    const shipping = Math.min(extra.shipping_cost_per_order, Math.max(0, inp.cost * 0.4));
    const cogs = Math.max(10, Math.round(inp.cost - shipping));
    return {
      avg_order_value: inp.aov,
      cogs_per_order: cogs,
      shipping_cost_per_order: shipping,
      cod_fee_per_order: extra.cod_fee_per_order,
      return_shipping_loss: extra.return_shipping_loss,
      cod_return_rate: inp.codRate,
      monthly_orders: inp.orders,
      monthly_ad_budget: inp.ads,
      fixed_monthly_costs: extra.fixed_monthly_costs,
      available_working_capital: extra.available_working_capital,
      monthly_fulfilment_capacity: Math.max(
        extra.monthly_fulfilment_capacity,
        Math.round(inp.orders * 1.5)
      ),
    };
  }

  function fmtEGP(val, signed) {
    if (typeof val !== "number" || Number.isNaN(val)) return "—";
    const r = Math.round(val);
    const prefix = signed && r > 0 ? "+" : "";
    return `${prefix}${r.toLocaleString("en-US")} EGP`;
  }

  function renderAgentInspector(agentId) {
    const profile = AGENT_PROFILES[agentId] || AGENT_PROFILES.supervisor;
    const titleEl = document.getElementById("insp-agent-title");
    const badgeEl = document.getElementById("insp-agent-badge");
    const descEl = document.getElementById("insp-agent-desc");
    const toolsEl = document.getElementById("insp-tools");

    if (titleEl) titleEl.textContent = profile.title;
    if (badgeEl) {
      badgeEl.textContent = profile.badge;
      badgeEl.className = profile.badgeClass;
    }
    if (descEl) descEl.textContent = profile.desc;
    if (toolsEl) {
      toolsEl.innerHTML = profile.tools
        .map((t) => `<span class="tool-pill">${t}</span>`)
        .join("");
    }
  }

  function readMathInputs() {
    const aov = Math.max(50, Number(document.getElementById("inp-aov")?.value || 650));
    const cost = Math.max(0, Number(document.getElementById("inp-cost")?.value || 290));
    const orders = Math.max(10, Number(document.getElementById("inp-orders")?.value || 420));
    const ads = Math.max(0, Number(document.getElementById("inp-ads")?.value || 40000));
    const codPct = Math.min(85, Math.max(0, Number(document.getElementById("inp-cod")?.value || 22)));
    const comp = Math.max(50, Number(document.getElementById("inp-comp")?.value || 590));
    return { aov, cost, orders, ads, codRate: codPct / 100, comp };
  }

  function applyMathPreset(presetKey) {
    const p = MATH_PRESETS[presetKey];
    if (!p) return;
    state.activeMathPreset = presetKey;
    document.getElementById("inp-aov").value = p.aov;
    document.getElementById("inp-cost").value = p.cost;
    document.getElementById("inp-orders").value = p.orders;
    document.getElementById("inp-ads").value = p.ads;
    document.getElementById("inp-cod").value = p.cod;
    document.getElementById("inp-comp").value = p.comp;
    document.querySelectorAll("[data-scenario]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.scenario === presetKey));
    });
    solveRealGameTheory();
  }

  function renderCoordResult(coord, pricing) {
    if (!coord) return;
    const branches = coord.backward_induction_tree || [];
    const targetPolicy =
      state.selectedBranchPolicy === "optimal"
        ? coord.optimal_leader_policy
        : state.selectedBranchPolicy;

    const branch =
      branches.find((b) => b.leader_policy === targetPolicy) || branches[0];
    const minimax = coord.minimax_audit;
    const worstForBranch =
      minimax?.worst_case_by_policy?.[targetPolicy] ??
      minimax?.selected_policy_worst_case_profit ??
      0;
    const isSafe = worstForBranch >= 0;

    const branchProfit = branch
      ? branch.projected_monthly_profit
      : coord.coordinated_monthly_profit;
    const baseline = coord.baseline_monthly_profit || 1;
    const branchUpliftPct =
      state.selectedBranchPolicy === "optimal"
        ? coord.coordination_profit_uplift_pct
        : ((branchProfit - baseline) / Math.max(Math.abs(baseline), 1)) * 100;

    // Top 4 KPIs
    const kpiProfit = document.getElementById("kpi-profit");
    const kpiUplift = document.getElementById("kpi-uplift");
    const kpiMinimax = document.getElementById("kpi-minimax");
    const kpiTrust = document.getElementById("kpi-trust");

    if (kpiProfit) kpiProfit.textContent = fmtEGP(branchProfit, false);
    if (kpiUplift) {
      const sign = branchUpliftPct >= 0 ? "+" : "";
      kpiUplift.textContent = `${sign}${branchUpliftPct.toFixed(1)}%`;
    }
    if (kpiMinimax) kpiMinimax.textContent = fmtEGP(worstForBranch, true);
    if (kpiTrust && !state.isStreaming) {
      kpiTrust.textContent = isSafe
        ? "معتمد · HiGHS LP"
        : "تحذير Minimax · خطر";
    }

    const metaEl = document.getElementById("sim-meta-summary");
    if (metaEl) {
      const src = state.apiConnected ? "LIVE SciPy HiGHS" : "Offline Preview";
      metaEl.textContent = `${src} · Optimal: ${coord.optimal_leader_policy} · Viewing: ${targetPolicy} · Eq: ${branch?.equilibrium_type || coord.equilibrium_type}`;
    }

    // 4-Follower Nash Grid
    const gtSummary = document.getElementById("insp-gt-summary");
    const followersGrid = document.getElementById("insp-followers-grid");
    if (gtSummary) {
      const optNote =
        targetPolicy === coord.optimal_leader_policy
          ? "★ هذه هي السياسة المثلى بـ Backward Induction!"
          : `السياسة المثلى التي اختارها HiGHS هي (${coord.optimal_leader_policy}).`;
      gtSummary.textContent = `${POLICY_LABELS_AR[targetPolicy] || targetPolicy} — ${optNote}`;
    }
    if (followersGrid && branch?.followers) {
      followersGrid.innerHTML = branch.followers
        .map(
          (f) =>
            `<div class="follower-item"><strong>${f.agent_role}</strong><span>${f.chosen_action} (${fmtEGP(f.payoff, false)})</span></div>`
        )
        .join("");
    }

    // Critic Minimax Box
    const criticBox = document.getElementById("insp-critic-box");
    const criticVerdict = document.getElementById("insp-critic-verdict");
    if (criticBox && criticVerdict && minimax) {
      if (isSafe) {
        criticBox.className = "inspector-box inspector-box--teal";
        criticVerdict.textContent = `اجتاز القرار اختبار Exact LP Minimax: أسوأ ربح تحت صدمة (${minimax.selected_policy_worst_state}) هو ${fmtEGP(worstForBranch, true)}. أكثر سياسة أماناً: ${minimax.pure_minimax_policy} (${fmtEGP(minimax.pure_minimax_security_value, true)}).`;
      } else {
        criticBox.className = "inspector-box inspector-box--pink";
        criticVerdict.textContent = `تحذير من Critic Agent! هذه السياسة تسجّل خسارة في أسوأ صدمة سوقية (${fmtEGP(worstForBranch, true)}). محرك LP Minimax يوصي بالتحوّل إلى ${minimax.pure_minimax_policy} بحد أمان ${fmtEGP(minimax.pure_minimax_security_value, true)}.`;
      }
    }

    // 2-Player Stackelberg vs Bertrand-Nash Strip
    if (pricing) {
      const elStack = document.getElementById("stat-stack-price");
      const elRival = document.getElementById("stat-rival-price");
      const elNash = document.getElementById("stat-nash-price");
      const elAntic = document.getElementById("stat-anticipation");
      if (elStack) elStack.textContent = `${pricing.stackelberg.leader.price.toFixed(1)} EGP`;
      if (elRival) elRival.textContent = `${pricing.stackelberg.follower.price.toFixed(1)} EGP`;
      if (elNash) elNash.textContent = `${pricing.bertrand_nash.leader.price.toFixed(1)} EGP`;
      if (elAntic) elAntic.textContent = fmtEGP(pricing.value_of_anticipation, true);
    }

    if (window.RitaArchitecture3D) {
      window.RitaArchitecture3D.setScenarioVisuals({
        minimaxNegative: !isSafe,
      });
    }
  }

  async function solveRealGameTheory() {
    const inp = readMathInputs();
    const coordPayload = {
      business_id: "demo_startup_egypt",
      currency: "EGP",
      avg_order_value: inp.aov,
      unit_cost: inp.cost,
      monthly_orders: inp.orders,
      monthly_ad_budget: inp.ads,
      cod_return_rate: inp.codRate,
      return_shipping_loss: 55,
      fixed_monthly_costs: 25000,
      competitor_price: inp.comp,
      tie_breaking: state.tieBreaking,
    };

    const pricingPayload = {
      business_id: "demo_startup_egypt",
      currency: "EGP",
      competitor_label: "المنافس الرئيسي",
      leader: {
        current_price: inp.aov,
        unit_cost: inp.cost,
        current_monthly_units: inp.orders,
      },
      follower: {
        current_price: inp.comp,
        unit_cost: Math.max(20, inp.cost * 0.95),
        current_monthly_units: inp.orders,
      },
    };

    if (!state.apiConnected) {
      // Lightweight fallback preview when opened via file://
      const net = (inp.aov - inp.cost) * inp.orders * (1 - inp.codRate) - inp.ads;
      const fallbackCoord = {
        optimal_leader_policy: inp.codRate > 0.25 ? "cash_protection" : "price_defense",
        equilibrium_type: "pure_nash",
        baseline_monthly_profit: net,
        coordinated_monthly_profit: net * 1.19,
        coordination_profit_uplift_pct: 19.0,
        backward_induction_tree: [
          "balanced_scale",
          "aggressive_growth",
          "cash_protection",
          "price_defense",
        ].map((pol) => ({
          leader_policy: pol,
          equilibrium_type: "pure_nash",
          projected_monthly_profit:
            net * (pol === "aggressive_growth" ? 1.24 : pol === "cash_protection" ? 1.09 : 1.19),
          followers: [
            { agent_role: "or_strategist", chosen_action: "optimize_allocation", payoff: net * 0.3 },
            { agent_role: "data_analyst", chosen_action: "protect_margin", payoff: net * 0.25 },
            { agent_role: "competitor_strategist", chosen_action: "stackelberg_lead", payoff: net * 0.25 },
            { agent_role: "research_playbook", chosen_action: "cod_reduction", payoff: net * 0.2 },
          ],
        })),
        minimax_audit: {
          selected_policy_worst_case_profit: net * 0.45,
          selected_policy_worst_state: "cod_return_spike",
          pure_minimax_policy: "cash_protection",
          pure_minimax_security_value: net * 0.62,
          worst_case_by_policy: {
            balanced_scale: net * 0.42,
            aggressive_growth: -Math.abs(net) * 0.18,
            cash_protection: net * 0.62,
            price_defense: net * 0.48,
          },
          safety_passed: true,
        },
      };
      const fallbackPricing = {
        stackelberg: { leader: { price: inp.aov * 1.04 }, follower: { price: inp.comp * 1.02 } },
        bertrand_nash: { leader: { price: inp.aov * 0.98 }, follower: { price: inp.comp * 0.99 } },
        value_of_anticipation: Math.max(4200, net * 0.08),
      };
      state.lastCoordResult = fallbackCoord;
      state.lastPricingResult = fallbackPricing;
      renderCoordResult(fallbackCoord, fallbackPricing);
      return;
    }

    try {
      const [resCoord, resPricing] = await Promise.all([
        fetch("/api/game-theory/multi-follower-stackelberg", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(coordPayload),
        }),
        fetch("/api/game-theory/stackelberg", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(pricingPayload),
        }),
      ]);

      if (resCoord.ok) {
        state.lastCoordResult = await resCoord.json();
      }
      if (resPricing.ok) {
        state.lastPricingResult = await resPricing.json();
      }
      renderCoordResult(state.lastCoordResult, state.lastPricingResult);
    } catch (err) {
      console.warn("Game theory API error:", err);
    }
  }

  // =========================================================
  // LIVE 7-AGENT SSE STREAMING CONNECTED TO 3D ARCHITECTURE
  // =========================================================
  function appendTraceItem(role, tool, status, latencyMs, reason) {
    const list = document.getElementById("live-trace-list");
    if (!list) return;
    const item = document.createElement("li");
    const cls =
      status === "running"
        ? "trace-item trace-item--running"
        : status === "completed"
          ? "trace-item trace-item--done"
          : "trace-item";
    item.className = cls;
    const roleLabel = ROLE_LABELS_AR[role] || role;
    const msText = latencyMs > 0 ? `${Math.round(latencyMs)} ms` : status;
    item.innerHTML = `
      <div class="trace-item-top">
        <span>${roleLabel} ← ${tool}</span>
        <span class="nb-tag">${msText}</span>
      </div>
      <span class="trace-item-meta">${reason || role}</span>
    `;
    list.appendChild(item);
    list.scrollTop = list.scrollHeight;
  }

  async function runLiveStartupTurn() {
    if (state.isStreaming) return;
    const promptEl = document.getElementById("live-prompt-input");
    const respEl = document.getElementById("live-response-body");
    const traceList = document.getElementById("live-trace-list");
    const btnAsk = document.getElementById("btn-ask-rita-live");
    const trustPill = document.getElementById("live-trust-pill");
    const latencyPill = document.getElementById("live-latency-pill");

    const message = (promptEl?.value || "").trim();
    if (!message) return;

    // If the prompt or profile numbers changed, use a fresh business_id & session_id
    // so LangGraph memory never replays stale numbers from a previous company!
    const profileFacts = buildProfileFactsPayload();
    const runSignature = `${message}::${JSON.stringify(profileFacts)}`;
    if (state.lastPrompt && state.lastPrompt !== runSignature) {
      state.sessionId = `defense_${Date.now().toString(36)}`;
      state.businessId = `startup_${Date.now().toString(36)}`;
    }
    state.lastPrompt = runSignature;
    if (!state.businessId) state.businessId = `startup_${Date.now().toString(36)}`;

    if (!state.apiConnected) {
      if (respEl) {
        respEl.classList.remove("is-empty");
        respEl.textContent =
          "السيرفر المحلي (Landing/server.py) غير شغّال حالياً.\nشغّل ملف Landing/start-demo.ps1 عشان تتصل بـ 7 وكلاء ريتا الحقيقيين وتشوف الـ 3D بيتفاعل مع الـ SSE لايف!";
      }
      if (window.RitaArchitecture3D) window.RitaArchitecture3D.runStepCycle();
      return;
    }

    state.isStreaming = true;
    if (btnAsk) btnAsk.disabled = true;
    if (respEl) {
      respEl.classList.remove("is-empty");
      respEl.textContent = "جاري تشغيل الـ 7 وكلاء في سيرفر ريتا...";
    }
    if (traceList) traceList.innerHTML = "";
    if (latencyPill) latencyPill.textContent = "STREAMING...";

    const activeRolesSet = new Set(["user", "supervisor"]);
    if (window.RitaArchitecture3D) {
      window.RitaArchitecture3D.setLiveAgents(
        ["user", "supervisor"],
        "لايف: صاحب البيزنس أرسل السيناريو ← المشرف القائد (Supervisor) يحلل الطلب ويختار الوكلاء..."
      );
    }

    let fullText = "";
    let firstDelta = true;

    try {
      const response = await fetch(`/api/sessions/${encodeURIComponent(state.sessionId)}/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          locale: "ar",
          business_id: state.businessId,
          niche: "ecommerce",
          currency: "EGP",
          profile_facts: profileFacts,
        }),
      });

      if (!response.ok || !response.body) {
        throw new Error(`HTTP ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split("\n\n");
        buffer = frames.pop() || "";

        for (const frame of frames) {
          let eventName = "";
          let dataStr = "";
          for (const line of frame.split("\n")) {
            if (line.startsWith("event:")) eventName = line.slice(6).trim();
            if (line.startsWith("data:")) dataStr += line.slice(5).trim();
          }
          if (!eventName || !dataStr) continue;

          let data;
          try {
            data = JSON.parse(dataStr);
          } catch (_) {
            continue;
          }

          if (eventName === "agent.step") {
            const role = data.agent_role || "supervisor";
            if (data.status === "running") {
              activeRolesSet.add(role);
              if (window.RitaArchitecture3D) {
                window.RitaArchitecture3D.setLiveAgents(
                  Array.from(activeRolesSet),
                  `لايف الآن: ${ROLE_LABELS_AR[role] || role} يشغّل أداة (${data.tool})...`
                );
              }
            } else {
              activeRolesSet.delete(role);
              if (window.RitaArchitecture3D) {
                window.RitaArchitecture3D.setLiveAgents(
                  [role, "supervisor"],
                  `اكتمل: ${ROLE_LABELS_AR[role] || role} ← ${data.tool} (${Math.round(data.latency_ms || 0)} ms)`
                );
              }
            }
            appendTraceItem(role, data.tool, data.status, data.latency_ms || 0, data.reason || "");
          } else if (eventName === "profile.patch") {
            const count = (data.facts_updated || []).length;
            appendTraceItem("diagnostic", "profile.patch", "completed", 0, `تم حفظ ${count} حقائق في الملف الحي`);
          } else if (eventName === "engine.result") {
            appendTraceItem(
              "data_analyst",
              "engine.result",
              "completed",
              0,
              `هامش الطلب: ${fmtEGP(data.net_margin_per_order, false)} · صافي شهري: ${fmtEGP(data.monthly_net_profit, false)}`
            );
          } else if (eventName === "or.result") {
            appendTraceItem(
              "or_strategist",
              `OR: ${data.model_name}`,
              "completed",
              0,
              `تحسن متوقع +${Number(data.objective_uplift_pct || 0).toFixed(1)}%`
            );
          } else if (eventName === "plan.ready") {
            const count = (data.playbooks || []).length;
            appendTraceItem("research_playbook", "plan.ready", "completed", 0, `تم ترشيح ${count} Playbooks مفلترة`);
          } else if (eventName === "trust.verified") {
            if (window.RitaArchitecture3D) {
              window.RitaArchitecture3D.setLiveAgents(
                ["critic", "supervisor"],
                `بوابة الناقد (Critic): تم التحقق من ${data.verified_numbers} رقم موثّق (${data.unverified_numbers} غير موثّق)`
              );
            }
            const kpiTrust = document.getElementById("kpi-trust");
            const passed = data.passed && data.critic_passed;
            if (kpiTrust) {
              kpiTrust.textContent = passed
                ? `معتمد · ${data.verified_numbers} رقم موثّق`
                : "مراجعة Critic";
            }
            if (trustPill) {
              trustPill.textContent = `${data.verified_numbers} رقم موثّق · ${data.unverified_numbers} هلوسة`;
            }
            appendTraceItem(
              "critic",
              "trust.verified",
              "completed",
              0,
              `Verified=${data.verified_numbers}, Unverified=${data.unverified_numbers}, Critic=${data.critic_passed ? "APPROVED" : "REVISED"}`
            );
          } else if (eventName === "text.delta") {
            if (firstDelta) {
              fullText = "";
              firstDelta = false;
            }
            fullText += data.delta || "";
            if (respEl) {
              respEl.textContent = fullText;
              respEl.scrollTop = respEl.scrollHeight;
            }
          } else if (eventName === "stream.done") {
            if (latencyPill) {
              latencyPill.textContent = `DONE · ${(Number(data.latency_ms || 0) / 1000).toFixed(1)}s`;
            }
            if (window.RitaArchitecture3D) {
              window.RitaArchitecture3D.clearLiveAgents(
                `اكتملت دورة الـ 7 وكلاء الحقيقية بنجاح في ${(Number(data.latency_ms || 0) / 1000).toFixed(1)} ثانية!`
              );
            }
          } else if (eventName === "stream.error") {
            appendTraceItem("supervisor", "stream.error", "failed", 0, data.message_ar || data.message_en || "خطأ");
            if (respEl) {
              respEl.textContent = data.message_ar || data.message_en || "حدث خطأ أثناء الاتصال بالوكلاء.";
            }
          }
        }
      }
    } catch (err) {
      if (respEl) {
        respEl.textContent = `تعذر إكمال البث الحي (${err.message}). تأكد إن Landing/server.py شغّال، ويمكنك استخدام معمل SciPy HiGHS بالأسفل أوفلاين.`;
      }
      if (latencyPill) latencyPill.textContent = "ERROR";
      if (window.RitaArchitecture3D) {
        window.RitaArchitecture3D.clearLiveAgents("انقطع الاتصال بالبث الحي — يمكنك التجربة مرة أخرى.");
      }
    } finally {
      state.isStreaming = false;
      if (btnAsk) btnAsk.disabled = false;
    }
  }

  async function checkLiveBackend() {
    const badge = document.getElementById("live-status-badge");
    const txt = document.getElementById("live-status-text");

    if (window.location.protocol === "file:") {
      state.apiConnected = false;
      if (txt) txt.textContent = "OFFLINE PREVIEW · شغّل start-demo.ps1 للاتصال الحي";
      return;
    }

    try {
      const res = await fetch("/api/health", { cache: "no-store" });
      if (!res.ok) throw new Error("not ok");
      const info = await res.json();
      state.apiConnected = true;
      state.agentMode = info.agentMode || "multi_agent";
      if (badge) badge.classList.add("is-connected");
      if (txt) {
        const count = (info.agentRoster || []).length || 7;
        txt.textContent = `LIVE PYTHON API · ${count} AGENTS (${info.agentMode})`;
      }
    } catch (_) {
      state.apiConnected = false;
      if (txt) txt.textContent = "OFFLINE MODE · شغّل Landing/start-demo.ps1 للوضع الحي";
    }
  }

  window.onRitaAgentSelected = function (agentId) {
    state.selectedAgent = agentId;
    renderAgentInspector(agentId);
  };

  async function initApp() {
    renderAgentInspector(state.selectedAgent);
    await checkLiveBackend();
    await solveRealGameTheory();

    // Live Startup Prompt Presets
    document.querySelectorAll("[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.preset;
        const ta = document.getElementById("live-prompt-input");
        if (ta && STARTUP_PROMPTS[key]) {
          ta.value = STARTUP_PROMPTS[key];
          state.sessionId = `defense_${Date.now().toString(36)}`;
          state.businessId = `startup_${Date.now().toString(36)}`;
        }
        if (key === "startup_fashion") applyMathPreset("pricing_war");
        if (key === "startup_cod") applyMathPreset("cod_crisis");
        if (key === "startup_full") applyMathPreset("scale_or");
      });
    });

    const btnAsk = document.getElementById("btn-ask-rita-live");
    if (btnAsk) btnAsk.addEventListener("click", runLiveStartupTurn);

    const btnNew = document.getElementById("btn-new-session");
    if (btnNew) {
      btnNew.addEventListener("click", () => {
        state.sessionId = `defense_${Date.now().toString(36)}`;
        state.businessId = `startup_${Date.now().toString(36)}`;
        state.lastPrompt = "";
        const respEl = document.getElementById("live-response-body");
        const traceList = document.getElementById("live-trace-list");
        if (respEl) {
          respEl.classList.add("is-empty");
          respEl.textContent = "تم فتح جلسة جديدة جاهزة لسؤال الدكتور التالي!";
        }
        if (traceList) traceList.innerHTML = "";
      });
    }

    // Real HiGHS Math Lab controls
    const btnSolve = document.getElementById("btn-solve-highs");
    if (btnSolve) btnSolve.addEventListener("click", solveRealGameTheory);

    ["inp-aov", "inp-cost", "inp-orders", "inp-ads", "inp-cod", "inp-comp"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("change", solveRealGameTheory);
    });

    document.querySelectorAll("[data-scenario]").forEach((btn) => {
      btn.addEventListener("click", () => applyMathPreset(btn.dataset.scenario));
    });

    document.querySelectorAll("[data-policy]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedBranchPolicy = btn.dataset.policy;
        document.querySelectorAll("[data-policy]").forEach((b) => {
          b.setAttribute("aria-pressed", String(b.dataset.policy === state.selectedBranchPolicy));
        });
        renderCoordResult(state.lastCoordResult, state.lastPricingResult);
      });
    });

    document.querySelectorAll("[data-tie]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.tieBreaking = btn.dataset.tie;
        document.querySelectorAll("[data-tie]").forEach((b) => {
          b.setAttribute("aria-pressed", String(b.dataset.tie === state.tieBreaking));
        });
        solveRealGameTheory();
      });
    });

    const btnStep = document.getElementById("btn-sim-step");
    if (btnStep) {
      btnStep.addEventListener("click", () => {
        if (window.RitaArchitecture3D) window.RitaArchitecture3D.runStepCycle();
      });
    }

    const btnResetCam = document.getElementById("btn-sim-reset-cam");
    if (btnResetCam) {
      btnResetCam.addEventListener("click", () => {
        if (window.RitaArchitecture3D) window.RitaArchitecture3D.resetCamera();
      });
    }
  }

  window.addEventListener("DOMContentLoaded", initApp);
})();
