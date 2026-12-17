import { useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  FileDown,
  FileText,
  Globe,
  Loader2,
  Printer,
  Share2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ReportSectionKey } from "@/api/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ReportPreviewCanvas } from "@/features/reports/ReportPreviewCanvas";
import { cn } from "@/lib/utils";
import { useReportsStore } from "@/stores/reportsStore";
import { trackEvent } from "@/telemetry/telemetryClient";

const SECTION_KEYS: ReportSectionKey[] = [
  "executive_summary",
  "financial_scenarios",
  "or_optimization",
  "action_plan",
  "provenance_footnotes",
];

export function ReportsExportView() {
  const { t, i18n } = useTranslation();
  const reportLocale = useReportsStore((s) => s.reportLocale);
  const selectedSections = useReportsStore((s) => s.selectedSections);
  const isExporting = useReportsStore((s) => s.isExporting);
  const exportHistory = useReportsStore((s) => s.exportHistory);
  const lastExportedRecord = useReportsStore((s) => s.lastExportedRecord);
  const setReportLocale = useReportsStore((s) => s.setReportLocale);
  const toggleSection = useReportsStore((s) => s.toggleSection);
  const exportReport = useReportsStore((s) => s.exportReport);

  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyLink = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore clipboard errors
    }
  };

  return (
    <div className="space-y-5 text-start">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              {t("reports.title")}
            </h2>
            <Badge variant="secondary">{t("reports.adapterBadge")}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {t("reports.subtitle")}
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isExporting !== null}
          onClick={() => window.print()}
          className="gap-1.5"
        >
          <Printer className="size-3.5" />
          <span>{t("reports.actions.printPreview")}</span>
        </Button>
      </div>

      {/* Export Controls Card */}
      <Card>
        <CardContent className="space-y-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Report Language Selector (independent of UI language) */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Globe className="size-3.5 text-brand-blue" />
                <span>{t("reports.controls.reportLanguage")}</span>
              </span>
              <div className="inline-flex rounded-lg border bg-secondary/50 p-0.5">
                <button
                  type="button"
                  disabled={isExporting !== null}
                  onClick={() => setReportLocale("en")}
                  className={cn(
                    "rounded-md px-3 py-1 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
                    reportLocale === "en"
                      ? "bg-card text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("reports.controls.englishLtr")}
                </button>
                <button
                  type="button"
                  disabled={isExporting !== null}
                  onClick={() => setReportLocale("ar")}
                  className={cn(
                    "rounded-md px-3 py-1 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
                    reportLocale === "ar"
                      ? "bg-card text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("reports.controls.arabicRtl")}
                </button>
              </div>
            </div>

            {/* One-Click PDF & Word (.docx) Export Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={isExporting !== null}
                onClick={() => {
                  trackEvent({
                    name: "report_exported",
                    properties: { format: "pdf", locale: reportLocale },
                  });
                  void exportReport("pdf");
                }}
                className="gap-1.5"
              >
                {isExporting === "pdf" ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <FileDown className="size-3.5" />
                )}
                <span>{t("reports.actions.exportPdf")}</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isExporting !== null}
                onClick={() => {
                  trackEvent({
                    name: "report_exported",
                    properties: { format: "docx", locale: reportLocale },
                  });
                  void exportReport("docx");
                }}
                className="gap-1.5"
              >
                {isExporting === "docx" ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <FileText className="size-3.5 text-brand-blue" />
                )}
                <span>{t("reports.actions.exportWord")}</span>
              </Button>
            </div>
          </div>

          {/* Section Inclusion Toggles */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {t("reports.controls.includeSections")}
              </p>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {selectedSections.length}/{SECTION_KEYS.length}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SECTION_KEYS.map((key) => {
                const active = selectedSections.includes(key);
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={isExporting !== null}
                    onClick={() => toggleSection(key)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
                      active
                        ? "border-brand-blue bg-accent text-accent-foreground"
                        : "border-border bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t(`reports.sections.${key}`)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live Long-Running Export Progress Status */}
          {isExporting && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2.5 rounded-lg border border-blue-200 bg-accent/60 px-3.5 py-2.5 text-xs text-accent-foreground"
            >
              <Loader2 className="size-4 shrink-0 animate-spin text-brand-blue" />
              <span className="font-medium">
                {t("reports.exportingProgress", {
                  format: isExporting.toUpperCase(),
                  locale: reportLocale.toUpperCase(),
                })}
              </span>
            </div>
          )}

          {/* Latest Export Confirmation & Secure Share Link */}
          {lastExportedRecord && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
                <div className="min-w-0">
                  <p className="truncate font-semibold text-emerald-950">
                    {t("reports.exportSuccess", {
                      file: lastExportedRecord.file_name,
                    })}
                  </p>
                  <p className="font-mono text-[11px] text-emerald-800" dir="ltr">
                    {lastExportedRecord.share_url}
                  </p>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  void handleCopyLink(
                    lastExportedRecord.export_id,
                    lastExportedRecord.share_url,
                  )
                }
                className="h-7 shrink-0 gap-1.5 border-emerald-300 bg-white text-emerald-900"
              >
                {copiedId === lastExportedRecord.export_id ? (
                  <>
                    <Check className="size-3" />
                    <span>{t("chat.copied")}</span>
                  </>
                ) : (
                  <>
                    <Share2 className="size-3" />
                    <span>{t("reports.actions.copyShareLink")}</span>
                  </>
                )}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Live Executive Preview Canvas */}
      <ReportPreviewCanvas />

      {/* Recent Exports History */}
      {exportHistory.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">
              {t("reports.historyTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {exportHistory.map((item) => {
              const formattedDate = new Intl.DateTimeFormat(
                i18n.language === "ar" ? "ar-EG-u-nu-latn" : "en-US",
                { dateStyle: "short", timeStyle: "short" },
              ).format(new Date(item.created_at));
              return (
                <div
                  key={item.export_id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-slate-50/70 px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Badge
                      variant={item.format === "pdf" ? "default" : "accent"}
                      className="uppercase"
                    >
                      {item.format}
                    </Badge>
                    <Badge variant="outline" className="uppercase">
                      {item.locale}
                    </Badge>
                    <span className="truncate font-mono text-[11px] text-foreground">
                      {item.file_name}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {formattedDate}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        void handleCopyLink(item.export_id, item.share_url)
                      }
                      className="h-7 gap-1 px-2 text-xs"
                    >
                      {copiedId === item.export_id ? (
                        <Check className="size-3 text-emerald-600" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                      <span>{t("reports.actions.copyShareLink")}</span>
                    </Button>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
