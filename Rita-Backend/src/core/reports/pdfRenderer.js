const escapeHtml = (str) =>
  String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export const renderReportHtml = (payload) => {
  const isRtl = payload.locale === "ar";
  const dir = isRtl ? "rtl" : "ltr";

  const sectionsHtml = (payload.sections || [])
    .map((sec) => {
      const rows = (sec.metrics || [])
        .map(
          (m) =>
            `<tr><td>${escapeHtml(m.key)}</td><td>${escapeHtml(m.value)}</td><td>${escapeHtml(m.provenance)}</td></tr>`,
        )
        .join("");
      return `<section><h2>${escapeHtml(sec.model)} (${escapeHtml(sec.modelVersion)})</h2><table><thead><tr><th>${isRtl ? "المؤشر" : "Metric"}</th><th>${isRtl ? "القيمة" : "Value"}</th><th>${isRtl ? "المصدر" : "Provenance"}</th></tr></thead><tbody>${rows}</tbody></table></section>`;
    })
    .join("");

  const planHtml = payload.actionPlan?.steps?.length
    ? `<section><h2>${isRtl ? "خطة العمل" : "Action Plan"}</h2><ol>${payload.actionPlan.steps
        .map(
          (s) =>
            `<li><strong>${escapeHtml(s.title)}</strong> (${escapeHtml(s.status)}): ${escapeHtml(s.description)}</li>`,
        )
        .join("")}</ol></section>`
    : "";

  return `<!DOCTYPE html><html lang="${escapeHtml(payload.locale)}" dir="${dir}"><head><meta charset="utf-8"><title>${escapeHtml(payload.business.name)}</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#111}table{width:100%;border-collapse:collapse;margin:12px 0}th,td{border:1px solid #ddd;padding:8px;text-align:${isRtl ? "right" : "left"}}</style></head><body><h1>${escapeHtml(payload.business.name)}</h1>${sectionsHtml}${planHtml}</body></html>`;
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
 * Renders report to PDF buffer. Uses injected Playwright renderer in production when available,
 * and falls back cleanly to a deterministic valid PDF-1.4 buffer in environments without Chromium.
 */
export const renderPdfBuffer = async (payload, { htmlToPdfFn = null } = {}) => {
  const html = renderReportHtml(payload);
  if (typeof htmlToPdfFn === "function") {
    return htmlToPdfFn(html);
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
