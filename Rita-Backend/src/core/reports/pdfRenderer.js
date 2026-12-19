import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const escapeHtml = (str) =>
  String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const METRIC_META = {
  deliveredOrderRate: { en: "Delivered Order Rate", ar: "نسبة الطلبات المُسلَّمة", type: "ratio" },
  effectiveRevenuePerOrder: { en: "Effective Revenue / Order", ar: "الإيراد الفعلي / طلب", type: "currency" },
  expectedCogsPerOrder: { en: "Expected COGS / Order", ar: "تكلفة البضاعة المتوقعة / طلب", type: "currency" },
  expectedShippingPerOrder: { en: "Expected Shipping / Order", ar: "تكلفة الشحن المتوقعة / طلب", type: "currency" },
  expectedPaymentFeePerOrder: { en: "Payment Fee / Order", ar: "رسوم الدفع / طلب", type: "currency" },
  contributionMarginPerOrder: { en: "Contribution Margin / Order", ar: "هامش المساهمة / طلب", type: "currency" },
  netMarginPerOrder: { en: "Net Margin / Order", ar: "صافي الهامش / طلب", type: "currency" },
  contributionMarginRatio: { en: "Contribution Margin Ratio", ar: "نسبة هامش المساهمة", type: "ratio" },
  breakevenCpa: { en: "Break-even CPA", ar: "نقطة تعادل CPA", type: "currency" },
  breakevenRoas: { en: "Break-even ROAS", ar: "نقطة تعادل ROAS", type: "multiplier" },
  monthlyGrossRevenue: { en: "Monthly Gross Revenue", ar: "إجمالي الإيراد الشهري", type: "currency" },
  monthlyEffectiveRevenue: { en: "Monthly Effective Revenue", ar: "صافي الإيراد الفعلي الشهري", type: "currency" },
  monthlyExpenses: { en: "Monthly Expenses", ar: "المصاريف الشهرية", type: "currency" },
  monthlyContribution: { en: "Monthly Contribution", ar: "إجمالي هامش المساهمة الشهري", type: "currency" },
  monthlyNetProfit: { en: "Monthly Net Profit", ar: "صافي الربح الشهري", type: "currency" },
  netMarginRatio: { en: "Net Margin Ratio", ar: "نسبة صافي الربح", type: "ratio" },
  breakEvenOrders: { en: "Break-even Orders", ar: "طلبات نقطة التعادل", type: "count" },
  optimalObjective: { en: "Optimal Objective Value", ar: "القيمة المثلى للهدف", type: "currency" },
  objectiveUplift: { en: "Profit Uplift", ar: "الزيادة في الربح", type: "currency" },
  baselineObjective: { en: "Baseline Profit", ar: "ربح خط الأساس", type: "currency" },
  availableCash: { en: "Available Cash", ar: "السيولة المتاحة", type: "currency" },
  runwayMonths: { en: "Cash Runway (Months)", ar: "فترة الكفاية النقدية (أشهر)", type: "count" },
};

const MODEL_TITLES = {
  unit_economics_scenarios: { en: "Unit Economics & Profit Scenarios", ar: "اقتصاديات الوحدة وسيناريوهات الربح" },
  cashflow_runway: { en: "Cashflow & Runway Analysis", ar: "تحليل التدفق النقدي وفترة الكفاية" },
  budget_allocation: { en: "OR Budget Allocation", ar: "التوزيع الأمثل للميزانية (OR)" },
  pricing_product_mix: { en: "OR Pricing & Product Mix", ar: "التسعير ومزيج المنتجات (OR)" },
  inventory_cashflow: { en: "OR Inventory & Cashflow", ar: "المخزون والسيولة (OR)" },
  sales_capacity: { en: "OR Sales Capacity Allocation", ar: "توزيع طاقة المبيعات (OR)" },
};

const PROVENANCE_LABELS = {
  computed: { en: "Computed", ar: "محسوب حتمياً", cls: "prov-computed" },
  optimized: { en: "OR Optimized", ar: "محسّن بـ OR", cls: "prov-optimized" },
  user_data: { en: "User Data", ar: "بيانات المستخدم", cls: "prov-user" },
  sourced: { en: "Sourced", ar: "مصدر موثّق", cls: "prov-sourced" },
  estimated: { en: "Estimated", ar: "تقديري", cls: "prov-estimated" },
};

const STATUS_LABELS = {
  done: { en: "Done", ar: "مكتمل", cls: "st-done" },
  in_progress: { en: "In Progress", ar: "قيد التنفيذ", cls: "st-progress" },
  todo: { en: "To Do", ar: "قيد الانتظار", cls: "st-todo" },
};

const humanizeKey = (key) =>
  String(key || "")
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (c) => c.toUpperCase());

const formatMetricValue = (key, rawValue, currency = "EGP", locale = "en") => {
  const num = Number(rawValue);
  if (!Number.isFinite(num)) return String(rawValue ?? "");
  const meta = METRIC_META[key];
  const loc = locale === "ar" ? "ar-EG" : "en-US";

  if (meta?.type === "ratio") {
    return `${(num * 100).toFixed(1)}%`;
  }
  if (meta?.type === "multiplier") {
    return `${num.toFixed(2)}x`;
  }
  if (meta?.type === "count") {
    return new Intl.NumberFormat(loc, { maximumFractionDigits: 0 }).format(num);
  }
  if (meta?.type === "currency") {
    try {
      return new Intl.NumberFormat(loc, {
        style: "currency",
        currency,
        maximumFractionDigits: 2,
      }).format(num);
    } catch {
      return `${currency} ${num.toLocaleString(loc, { maximumFractionDigits: 2 })}`;
    }
  }
  return new Intl.NumberFormat(loc, { maximumFractionDigits: 2 }).format(num);
};

const findMetric = (sections, key) => {
  for (let i = sections.length - 1; i >= 0; i--) {
    const found = (sections[i]?.metrics || []).find((m) => m.key === key);
    if (found) return Number(found.value);
  }
  return null;
};

const renderComparisonChartSvg = ({ rev, exp, net, currency, locale }) => {
  const isRtl = locale === "ar";
  const items = [
    {
      label: isRtl ? "الإيراد الفعلي" : "Effective Revenue",
      value: Math.max(0, rev || 0),
      color: "#2563eb",
    },
    {
      label: isRtl ? "المصاريف" : "Total Expenses",
      value: Math.max(0, exp || 0),
      color: "#64748b",
    },
    {
      label: isRtl ? "صافي الربح" : "Net Profit",
      value: Math.max(0, net || 0),
      color: (net || 0) >= 0 ? "#059669" : "#dc2626",
    },
  ];
  const maxVal = Math.max(1, ...items.map((i) => i.value));
  const chartW = 640;
  const chartH = 160;
  const barW = 120;
  const gap = 75;
  const startX = 65;

  const bars = items
    .map((item, idx) => {
      const h = Math.max(8, Math.round((item.value / maxVal) * 110));
      const x = startX + idx * (barW + gap);
      const y = chartH - 30 - h;
      const valText = formatMetricValue("monthlyEffectiveRevenue", item.value, currency, locale);
      return `
        <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="8" fill="${item.color}" />
        <text x="${x + barW / 2}" y="${y - 8}" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a">${escapeHtml(valText)}</text>
        <text x="${x + barW / 2}" y="${chartH - 10}" text-anchor="middle" font-size="11" fill="#475569">${escapeHtml(item.label)}</text>
      `;
    })
    .join("");

  return `
    <div class="card chart-card">
      <div class="card-head">
        <h3>${isRtl ? "ملخص الأداء المالي الشهري" : "Monthly Financial Snapshot"}</h3>
        <span class="prov-pill prov-computed">${isRtl ? "محسوب حتمياً" : "Computed"}</span>
      </div>
      <svg viewBox="0 0 ${chartW} ${chartH}" width="100%" height="160" xmlns="http://www.w3.org/2000/svg">
        <line x1="25" y1="${chartH - 30}" x2="${chartW - 25}" y2="${chartH - 30}" stroke="#e2e8f0" stroke-width="1.5" />
        ${bars}
      </svg>
    </div>
  `;
};

export const renderReportHtml = (payload) => {
  const isRtl = payload.locale === "ar";
  const dir = isRtl ? "rtl" : "ltr";
  const currency = payload.business?.baseCurrency || "EGP";
  const sections = payload.sections || [];
  const generatedDate = new Date().toLocaleDateString(isRtl ? "ar-EG" : "en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const rev = findMetric(sections, "monthlyEffectiveRevenue") ?? findMetric(sections, "monthlyGrossRevenue");
  const exp = findMetric(sections, "monthlyExpenses");
  const net = findMetric(sections, "monthlyNetProfit");
  const beOrders = findMetric(sections, "breakEvenOrders");
  const beCpa = findMetric(sections, "breakevenCpa");

  const kpis = [];
  if (rev !== null && Number.isFinite(rev)) {
    kpis.push({
      label: isRtl ? "الإيراد الفعلي الشهري" : "Monthly Revenue",
      value: formatMetricValue("monthlyEffectiveRevenue", rev, currency, payload.locale),
      cls: "kpi-blue",
    });
  }
  if (exp !== null && Number.isFinite(exp)) {
    kpis.push({
      label: isRtl ? "إجمالي المصاريف الشهرية" : "Monthly Expenses",
      value: formatMetricValue("monthlyExpenses", exp, currency, payload.locale),
      cls: "kpi-slate",
    });
  }
  if (net !== null && Number.isFinite(net)) {
    kpis.push({
      label: isRtl ? "صافي الربح الشهري" : "Monthly Net Profit",
      value: formatMetricValue("monthlyNetProfit", net, currency, payload.locale),
      cls: net >= 0 ? "kpi-green" : "kpi-red",
    });
  }
  if (beCpa !== null && Number.isFinite(beCpa)) {
    kpis.push({
      label: isRtl ? "نقطة تعادل CPA" : "Break-even CPA",
      value: formatMetricValue("breakevenCpa", beCpa, currency, payload.locale),
      cls: "kpi-amber",
    });
  } else if (beOrders !== null && Number.isFinite(beOrders)) {
    kpis.push({
      label: isRtl ? "طلبات نقطة التعادل" : "Break-even Orders",
      value: formatMetricValue("breakEvenOrders", beOrders, currency, payload.locale),
      cls: "kpi-amber",
    });
  }

  const kpiHtml = kpis.length
    ? `<div class="kpi-grid">${kpis
        .map(
          (k) => `
          <div class="kpi-card ${k.cls}">
            <div class="kpi-label">${escapeHtml(k.label)}</div>
            <div class="kpi-value">${escapeHtml(k.value)}</div>
          </div>`,
        )
        .join("")}</div>`
    : "";

  const chartHtml =
    rev !== null && exp !== null && net !== null
      ? renderComparisonChartSvg({ rev, exp, net, currency, locale: payload.locale })
      : "";

  // Count occurrences of each model so multiple runs are clearly labeled (#1, #2 / Latest)
  const modelCounts = {};
  for (const s of sections) {
    modelCounts[s.model] = (modelCounts[s.model] || 0) + 1;
  }
  const seenCounts = {};

  const sectionsHtml = sections
    .map((sec) => {
      seenCounts[sec.model] = (seenCounts[sec.model] || 0) + 1;
      const runIdx = seenCounts[sec.model];
      const totalForModel = modelCounts[sec.model];
      const modelTitleObj = MODEL_TITLES[sec.model];
      const baseTitle = modelTitleObj
        ? isRtl
          ? modelTitleObj.ar
          : modelTitleObj.en
        : humanizeKey(sec.model);
      const runBadge =
        totalForModel > 1
          ? runIdx === totalForModel
            ? isRtl
              ? "الأحدث"
              : "Latest Run"
            : isRtl
              ? `تشغيل #${runIdx}`
              : `Run #${runIdx}`
          : `v${sec.modelVersion}`;

      const rows = (sec.metrics || [])
        .map((m) => {
          const meta = METRIC_META[m.key];
          const label = meta ? (isRtl ? meta.ar : meta.en) : humanizeKey(m.key);
          const formatted = formatMetricValue(m.key, m.value, currency, payload.locale);
          const prov = PROVENANCE_LABELS[m.provenance] || {
            en: m.provenance,
            ar: m.provenance,
            cls: "prov-computed",
          };
          const provText = isRtl ? prov.ar : prov.en;
          return `
            <tr>
              <td class="metric-name">${escapeHtml(label)}</td>
              <td class="metric-val" dir="ltr">${escapeHtml(formatted)}</td>
              <td class="metric-prov"><span class="prov-pill ${prov.cls}">${escapeHtml(provText)}</span></td>
            </tr>`;
        })
        .join("");

      return `
        <section class="card table-card">
          <div class="card-head">
            <div>
              <h3>${escapeHtml(baseTitle)}</h3>
              <span class="sub-code">${escapeHtml(sec.model)} · v${escapeHtml(sec.modelVersion)}</span>
            </div>
            <span class="run-chip">${escapeHtml(runBadge)}</span>
          </div>
          <table>
            <thead>
              <tr>
                <th>${isRtl ? "المؤشر المالي" : "Metric"}</th>
                <th class="num-col">${isRtl ? "القيمة" : "Value"}</th>
                <th class="prov-col">${isRtl ? "المصدر" : "Source"}</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </section>`;
    })
    .join("");

  const planHtml = payload.actionPlan?.steps?.length
    ? `
      <section class="card plan-card">
        <div class="card-head">
          <h3>${isRtl ? "خطة التنفيذ المقترحة (3 خطوات)" : "Recommended Action Plan"}</h3>
          <span class="run-chip">${isRtl ? `الإصدار v${payload.actionPlan.version || 1}` : `v${payload.actionPlan.version || 1}`}</span>
        </div>
        <div class="plan-list">
          ${payload.actionPlan.steps
            .map((s, idx) => {
              const st = STATUS_LABELS[s.status] || {
                en: s.status,
                ar: s.status,
                cls: "st-todo",
              };
              const num = String(s.order || idx + 1).padStart(2, "0");
              return `
                <div class="plan-item">
                  <div class="plan-num">${num}</div>
                  <div class="plan-body">
                    <div class="plan-top">
                      <strong>${escapeHtml(s.title)}</strong>
                      <span class="st-pill ${st.cls}">${escapeHtml(isRtl ? st.ar : st.en)}</span>
                    </div>
                    ${s.description ? `<p>${escapeHtml(s.description)}</p>` : ""}
                  </div>
                </div>`;
            })
            .join("")}
        </div>
      </section>`
    : "";

  const fontStack = isRtl
    ? "'Segoe UI', 'Tahoma', 'Arial', sans-serif"
    : "'Segoe UI', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif";

  return `<!DOCTYPE html>
<html lang="${escapeHtml(payload.locale)}" dir="${dir}">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(payload.business.name)} — Rita Executive Report</title>
<style>
  @page { size: A4; margin: 14mm 14mm 16mm 14mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: ${fontStack};
    color: #0f172a;
    background: #ffffff;
    font-size: 12px;
    line-height: 1.5;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .hero {
    background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
    color: #ffffff;
    padding: 24px 28px;
    border-radius: 16px;
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    margin-bottom: 18px;
  }
  .eyebrow {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 1.4px;
    text-transform: uppercase;
    color: #60a5fa;
    margin-bottom: 6px;
  }
  .hero h1 {
    margin: 0 0 8px 0;
    font-size: 24px;
    font-weight: 800;
    letter-spacing: -0.3px;
  }
  .meta-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 11px;
    color: #cbd5e1;
  }
  .meta-chip {
    background: rgba(255,255,255,0.1);
    border: 1px solid rgba(255,255,255,0.16);
    padding: 3px 10px;
    border-radius: 999px;
  }
  .verified-badge {
    background: rgba(16, 185, 129, 0.18);
    border: 1px solid rgba(52, 211, 153, 0.45);
    color: #6ee7b7;
    padding: 6px 12px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 700;
    white-space: nowrap;
  }
  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 12px;
    margin-bottom: 18px;
  }
  .kpi-card {
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    padding: 13px 14px;
    background: #f8fafc;
    border-top: 3px solid #2563eb;
  }
  .kpi-card.kpi-blue { border-top-color: #2563eb; }
  .kpi-card.kpi-slate { border-top-color: #64748b; }
  .kpi-card.kpi-green { border-top-color: #059669; background: #ecfdf5; border-color: #a7f3d0; }
  .kpi-card.kpi-red { border-top-color: #dc2626; background: #fef2f2; border-color: #fecaca; }
  .kpi-card.kpi-amber { border-top-color: #d97706; }
  .kpi-label {
    font-size: 10px;
    font-weight: 600;
    color: #475569;
    margin-bottom: 6px;
  }
  .kpi-value {
    font-size: 16px;
    font-weight: 800;
    color: #0f172a;
    direction: ltr;
    text-align: ${isRtl ? "right" : "left"};
  }
  .card {
    border: 1px solid #e2e8f0;
    border-radius: 14px;
    padding: 16px 18px;
    margin-bottom: 16px;
    break-inside: avoid;
    background: #ffffff;
  }
  .card-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    margin-bottom: 12px;
    padding-bottom: 10px;
    border-bottom: 1px solid #f1f5f9;
  }
  .card-head h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    color: #0f172a;
  }
  .sub-code {
    font-size: 10px;
    color: #64748b;
    font-family: Consolas, monospace;
  }
  .run-chip {
    font-size: 10px;
    font-weight: 700;
    background: #f1f5f9;
    color: #334155;
    padding: 3px 9px;
    border-radius: 999px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 11px;
  }
  thead th {
    background: #f8fafc;
    color: #475569;
    font-weight: 700;
    padding: 8px 10px;
    text-align: ${isRtl ? "right" : "left"};
    border-bottom: 1.5px solid #e2e8f0;
  }
  thead th.num-col { text-align: ${isRtl ? "left" : "right"}; }
  thead th.prov-col { text-align: center; width: 115px; }
  tbody tr:nth-child(even) { background: #f8fafc; }
  tbody td {
    padding: 7px 10px;
    border-bottom: 1px solid #f1f5f9;
  }
  td.metric-name { font-weight: 600; color: #1e293b; }
  td.metric-val {
    font-family: Consolas, 'Segoe UI', monospace;
    font-weight: 700;
    color: #0f172a;
    text-align: ${isRtl ? "left" : "right"};
    white-space: nowrap;
  }
  td.metric-prov { text-align: center; }
  .prov-pill {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 9.5px;
    font-weight: 700;
  }
  .prov-computed { background: #ede9fe; color: #6d28d9; }
  .prov-optimized { background: #dcfce7; color: #15803d; }
  .prov-user { background: #e0f2fe; color: #0369a1; }
  .prov-sourced { background: #e0e7ff; color: #3730a3; }
  .prov-estimated { background: #fef3c7; color: #b45309; }
  .plan-list { display: flex; flex-direction: column; gap: 10px; }
  .plan-item {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    padding: 10px 12px;
    border: 1px solid #e2e8f0;
    border-radius: 10px;
    background: #f8fafc;
  }
  .plan-num {
    width: 28px;
    height: 28px;
    border-radius: 8px;
    background: #0f172a;
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    font-weight: 800;
    flex-shrink: 0;
  }
  .plan-body { flex: 1; }
  .plan-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .plan-body p { margin: 4px 0 0 0; font-size: 11px; color: #475569; }
  .st-pill { padding: 2px 8px; border-radius: 999px; font-size: 9.5px; font-weight: 700; }
  .st-done { background: #dcfce7; color: #15803d; }
  .st-progress { background: #dbeafe; color: #1d4ed8; }
  .st-todo { background: #f1f5f9; color: #475569; }
  .footer {
    margin-top: 12px;
    padding-top: 10px;
    border-top: 1px solid #e2e8f0;
    display: flex;
    justify-content: space-between;
    font-size: 10px;
    color: #64748b;
  }
</style>
</head>
<body>
  <header class="hero">
    <div>
      <div class="eyebrow">RITA STUDIO · ${isRtl ? "تقرير تنفيذي موثّق" : "EXECUTIVE VERIFIED REPORT"}</div>
      <h1>${escapeHtml(payload.business.name)}</h1>
      <div class="meta-row">
        <span class="meta-chip">${escapeHtml(payload.business.niche || "business")}</span>
        <span class="meta-chip">${escapeHtml(currency)}</span>
        <span class="meta-chip">${escapeHtml(generatedDate)}</span>
      </div>
    </div>
    <div class="verified-badge">✓ ${isRtl ? "موثّق عبر بوابة الثقة" : "Trust Gate Verified"}</div>
  </header>

  ${kpiHtml}
  ${chartHtml}
  ${sectionsHtml}
  ${planHtml}

  <footer class="footer">
    <span>${isRtl ? "تم التوليد تلقائياً عبر منصة ريتا (Rita Studio)" : "Generated deterministically by Rita Studio"}</span>
    <span>${isRtl ? "جميع الأرقام محسوبة وموثّقة — صفر تخمين" : "Zero unverified numbers · Deterministic Audit Trail"}</span>
  </footer>
</body>
</html>`;
};

const BROWSER_CANDIDATES = [
  process.env.CHROME_PATH,
  process.env.EDGE_PATH,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);

const findHeadlessBrowser = () => {
  for (const candidate of BROWSER_CANDIDATES) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      // Ignore permission issues
    }
  }
  return null;
};

const renderHtmlWithHeadlessBrowser = async (html) => {
  const browserPath = findHeadlessBrowser();
  if (!browserPath) return null;

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "rita-pdf-"));
  const htmlPath = path.join(tmpDir, "report.html");
  const pdfPath = path.join(tmpDir, "report.pdf");
  try {
    await fsp.writeFile(htmlPath, html, "utf8");
    const fileUrl = `file:///${htmlPath.replace(/\\/g, "/").replace(/^\/+/, "")}`;
    await execFileAsync(
      browserPath,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--no-pdf-header-footer",
        `--print-to-pdf=${pdfPath}`,
        fileUrl,
      ],
      { timeout: 25000 },
    );
    const pdfBuf = await fsp.readFile(pdfPath);
    if (pdfBuf.length > 500 && pdfBuf.subarray(0, 5).toString("utf8") === "%PDF-") {
      return pdfBuf;
    }
    return null;
  } catch {
    return null;
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
};

const escapePdfText = (s) =>
  String(s ?? "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");

const buildMinimalValidPdf = (lines) => {
  const safeLines = lines.slice(0, 40).map((l) => escapePdfText(l).slice(0, 90));
  const streamBody = [
    "BT",
    "/F1 11 Tf",
    "50 760 Td",
    "15 TL",
    ...safeLines.map((line, i) => `${i === 0 ? "" : "T* "}(${line}) Tj`),
    "ET",
  ].join("\n");

  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj",
    `4 0 obj << /Length ${Buffer.byteLength(streamBody, "utf8")} >> stream\n${streamBody}\nendstream endobj`,
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += `${obj}\n`;
  }
  const xrefPos = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, "utf8");
};

/**
 * Renders report to an executive A4 PDF buffer.
 * Prefers injected `htmlToPdfFn`, then local headless Edge/Chrome (full Arabic RTL + charts + tables),
 * and falls back cleanly to a minimal valid PDF-1.4 buffer in test/headless-less environments.
 */
export const renderPdfBuffer = async (payload, { htmlToPdfFn = null } = {}) => {
  const html = renderReportHtml(payload);
  if (typeof htmlToPdfFn === "function") {
    return htmlToPdfFn(html);
  }

  if (process.env.NODE_ENV !== "test") {
    const richPdf = await renderHtmlWithHeadlessBrowser(html);
    if (richPdf) return richPdf;
  }

  const lines = [
    `Rita Verified Report - ${payload.business.name}`,
    `Niche: ${payload.business.niche} | Currency: ${payload.business.baseCurrency} | Locale: ${payload.locale}`,
    "---",
  ];
  for (const sec of payload.sections || []) {
    lines.push(`Model: ${sec.model} (${sec.modelVersion})`);
    for (const m of sec.metrics || []) {
      lines.push(`  ${m.key}: ${m.value} [${m.provenance}]`);
    }
  }
  return buildMinimalValidPdf(lines);
};

export default renderPdfBuffer;
