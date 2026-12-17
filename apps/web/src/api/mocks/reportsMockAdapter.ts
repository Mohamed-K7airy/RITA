import type {
  ComputeResponse,
  LivingBusinessProfile,
  OptimizeResponse,
  ReportExportRecord,
  ReportExportRequest,
  ThreeStepPlan,
} from "@/api/contracts";

const EXPORTS_STORAGE_KEY = "rita.report_exports.v1";

export function loadMockExportHistory(): ReportExportRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(EXPORTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ReportExportRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function persistMockExportHistory(records: ReportExportRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(EXPORTS_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota errors
  }
}

function buildPrintableDocumentText(params: {
  request: ReportExportRequest;
  profile: LivingBusinessProfile;
  compute: ComputeResponse;
  optimize: OptimizeResponse;
  plan: ThreeStepPlan;
}): string {
  const { request, profile, compute, optimize, plan } = params;
  const isAr = request.locale === "ar";
  const dir = isAr ? "rtl" : "ltr";

  const title = isAr
    ? `تقرير ريتا التنفيذي — ${profile.overview.name}`
    : `Rita Executive Report — ${profile.overview.name}`;

  const sectionsHtml: string[] = [];

  if (request.sections.includes("executive_summary")) {
    sectionsHtml.push(`
      <section>
        <h2>${isAr ? "1. الملخص التنفيذي" : "1. Executive Summary"}</h2>
        <p><strong>${profile.overview.name}</strong> (${profile.overview.location}) — ${profile.overview.description}</p>
      </section>
    `);
  }

  if (request.sections.includes("financial_scenarios")) {
    sectionsHtml.push(`
      <section>
        <h2>${isAr ? "2. السيناريوهات المالية الثلاثة" : "2. 3-Scenario Financial Projections"}</h2>
        <table border="1" cellspacing="0" cellpadding="6" style="width:100%;border-collapse:collapse;">
          <thead>
            <tr>
              <th>${isAr ? "السيناريو" : "Scenario"}</th>
              <th>${isAr ? "الإيرادات" : "Revenue"}</th>
              <th>${isAr ? "المصروفات" : "Expenses"}</th>
              <th>${isAr ? "صافي الربح" : "Net Profit"}</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>${isAr ? "المتشائم" : "Pessimistic"}</td><td>${compute.scenarios.pessimistic.revenue}</td><td>${compute.scenarios.pessimistic.expenses}</td><td>${compute.scenarios.pessimistic.net_profit}</td></tr>
            <tr><td>${isAr ? "الأساسي" : "Base"}</td><td>${compute.scenarios.base.revenue}</td><td>${compute.scenarios.base.expenses}</td><td>${compute.scenarios.base.net_profit}</td></tr>
            <tr><td>${isAr ? "المتفائل" : "Optimistic"}</td><td>${compute.scenarios.optimistic.revenue}</td><td>${compute.scenarios.optimistic.expenses}</td><td>${compute.scenarios.optimistic.net_profit}</td></tr>
          </tbody>
        </table>
      </section>
    `);
  }

  if (request.sections.includes("or_optimization")) {
    sectionsHtml.push(`
      <section>
        <h2>${isAr ? "3. الحل الأمثل لمحرك بحوث العمليات (OR)" : "3. Operations Research Optimal Allocation"}</h2>
        <p>${isAr ? "نسبة الزيادة المثلى" : "Optimal Uplift"}: +${optimize.objective_uplift_pct}% | ${optimize.binding_constraint[request.locale]}</p>
        <p>${optimize.shadow_price_insight[request.locale]}</p>
      </section>
    `);
  }

  if (request.sections.includes("action_plan")) {
    const items = plan.steps
      .map(
        (s) =>
          `<li><strong>${s.order}. ${s.title[request.locale]}</strong> — ${s.expected_impact[request.locale]}</li>`,
      )
      .join("");
    sectionsHtml.push(`
      <section>
        <h2>${isAr ? "4. خطة الـ 3 خطوات التنفيذية" : "4. Three-Step Action Plan"}</h2>
        <ol>${items}</ol>
      </section>
    `);
  }

  return `<!doctype html>
<html lang="${request.locale}" dir="${dir}">
<head><meta charset="utf-8" /><title>${title}</title></head>
<body style="font-family:Arial,sans-serif;padding:24px;color:#0f172a;">
  <h1>${title}</h1>
  <p style="color:#64748b;">Generated via Rita ReportPayload (${request.format.toUpperCase()} · ${request.locale.toUpperCase()})</p>
  ${sectionsHtml.join("\n")}
</body>
</html>`;
}

/**
 * Isolated mock adapter for POST /api/v1/businesses/{id}/reports/export (S2-09 / S2-10 / S2-11).
 * Triggers a clean browser download for PDF (HTML-to-PDF preview artifact) or Word (.doc/.docx compatible)
 * while preserving the exact backend export contract for seamless production swap.
 */
export async function runMockReportExport(params: {
  request: ReportExportRequest;
  profile: LivingBusinessProfile;
  compute: ComputeResponse;
  optimize: OptimizeResponse;
  plan: ThreeStepPlan;
}): Promise<ReportExportRecord> {
  await new Promise((resolve) => window.setTimeout(resolve, 650));

  const { request, profile } = params;
  const slug = profile.overview.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "rita-business";
  const dateStamp = new Date().toISOString().slice(0, 10);
  const ext = request.format === "pdf" ? "pdf" : "docx";
  const fileName = `rita-report-${slug}-${request.locale}-${dateStamp}.${ext}`;

  const docHtml = buildPrintableDocumentText(params);

  if (typeof window !== "undefined") {
    const mimeType =
      request.format === "pdf"
        ? "application/pdf"
        : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    const blob = new Blob([docHtml], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const exportId = `exp_${Date.now().toString(36)}`;
  return {
    export_id: exportId,
    format: request.format,
    locale: request.locale,
    file_name: fileName,
    created_at: new Date().toISOString(),
    share_url: `https://app.rita.ai/r/${exportId}?lang=${request.locale}`,
    expires_in_days: 14,
    verified_numbers: params.profile.facts.length + 7,
  };
}
