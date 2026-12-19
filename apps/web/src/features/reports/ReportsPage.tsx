import { useEffect, useState } from "react";
import {
  Check,
  Download,
  FileText,
  Loader2,
  Printer,
  Share2,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { computeApi, reportsApi } from "@/api/services";
import type { Computation, ReportRecord, SupportedLocale } from "@/api/types";
import { EmptyState, ErrorAlert } from "@/components/common/FeedbackStates";
import { ProvenanceBadge } from "@/components/common/ProvenanceBadge";
import { RitaAvatar } from "@/components/common/RitaAvatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/input";
import { formatSafeDate } from "@/lib/formatters";
import { selectActiveBusiness, useAuthStore } from "@/stores/authStore";

export function ReportsPage() {
  const { t, i18n } = useTranslation();
  const uiLocale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";
  const business = useAuthStore(selectActiveBusiness);
  const isDemo = useAuthStore((s) => s.isDemo);
  const hasPermission = useAuthStore((s) => s.hasPermission);

  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [computations, setComputations] = useState<Computation[]>([]);
  const [format, setFormat] = useState<"pdf" | "docx">("pdf");
  const [reportLocale, setReportLocale] = useState<SupportedLocale>(uiLocale);
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const tr = i18n.getFixedT(reportLocale);

  useEffect(() => {
    if (!business || isDemo) return;
    Promise.all([
      reportsApi.list(business._id),
      computeApi.list(business._id),
    ])
      .then(([rRes, cRes]) => {
        setReports(rRes.reports ?? []);
        setComputations(cRes.computations ?? []);
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Failed to load reports"),
      );
  }, [business, isDemo]);

  if (!business) {
    return (
      <div className="mx-auto max-w-4xl p-6">
        <EmptyState
          icon={FileText}
          title={t("chat.createBusinessFirst")}
          description={t("reports.subtitle")}
        />
      </div>
    );
  }

  const handleGenerate = async () => {
    setError(null);
    setCreating(true);
    try {
      if (isDemo) {
        const rec: ReportRecord = {
          _id: `rep_${Date.now()}`,
          format,
          locale: reportLocale,
          status: "completed",
          fileName: `rita-executive-${reportLocale}.${format}`,
          createdAt: new Date().toISOString(),
        };
        setReports((prev) => [rec, ...prev]);
      } else {
        const ids = computations.slice(0, 3).map((c) => c._id);
        if (ids.length === 0) {
          setError(
            uiLocale === "ar"
              ? "شغّل حساب المحرك المالي أو محرك بحوث العمليات أولًا في صفحة المحاكي قبل تصدير التقرير."
              : "Run at least one Financial Engine or OR computation in Simulator before exporting a report.",
          );
          return;
        }
        const created = await reportsApi.create(business._id, {
          format,
          locale: reportLocale,
          includedComputationIds: ids,
        });
        setReports((prev) => [created, ...prev]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Report generation failed");
    } finally {
      setCreating(false);
    }
  };

  const handleDownload = async (id: string) => {
    if (isDemo) {
      window.print();
      return;
    }
    try {
      const res = await reportsApi.getDownloadUrl(business._id, id);
      if (res.url) {
        window.open(res.url, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch download link");
    }
  };

  const handleShare = async (id: string) => {
    if (isDemo) return;
    try {
      const res = await reportsApi.share(business._id, id, 7);
      const url = `${window.location.origin}/shared/reports/${res.shareToken}`;
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create share link");
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 text-start sm:p-6">
      {/* Controls (hidden cleanly during print) */}
      <div className="print-hide space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight">
              {t("reports.title")}
            </h1>
            <p className="text-xs text-muted-foreground">
              {t("reports.subtitle")}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => window.print()}
          >
            <Printer className="size-3.5" />
            <span>{t("reports.printPreview")}</span>
          </Button>
        </div>

        {error && <ErrorAlert message={error} />}

        <Card>
          <CardContent className="flex flex-wrap items-end gap-3 pt-5">
            <label className="space-y-1 text-xs font-medium">
              <span className="text-muted-foreground">{t("reports.format")}</span>
              <NativeSelect
                value={format}
                onChange={(e) => setFormat(e.target.value as "pdf" | "docx")}
                className="w-36"
              >
                <option value="pdf">PDF (.pdf)</option>
                <option value="docx">Word (.docx)</option>
              </NativeSelect>
            </label>

            <label className="space-y-1 text-xs font-medium">
              <span className="text-muted-foreground">
                {t("reports.reportLocale")}
              </span>
              <NativeSelect
                value={reportLocale}
                onChange={(e) =>
                  setReportLocale(e.target.value as SupportedLocale)
                }
                className="w-44"
              >
                <option value="en">English (LTR)</option>
                <option value="ar">العربية (RTL)</option>
              </NativeSelect>
            </label>

            <Button
              size="pill"
              disabled={creating}
              onClick={() => void handleGenerate()}
            >
              {creating ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <FileText className="size-3.5" />
              )}
              <span>{t("reports.exportBtn")}</span>
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Print-Grade Bilingual Executive Canvas (uses reportLocale on ALL badges!) */}
      <div
        dir={reportLocale === "ar" ? "rtl" : "ltr"}
        lang={reportLocale}
        className="rounded-2xl border border-border bg-card p-6 text-start"
      >
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div className="flex items-center gap-3">
            <RitaAvatar size="md" />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-accent-blue">
                {tr("app.name")}
              </p>
              <h2 className="text-lg font-bold text-foreground">
                {business.name}
              </h2>
              <p className="text-xs text-muted-foreground">
                {business.baseCurrency} · {tr(`taxonomy.niches.${business.niche}`)} ·{" "}
                {formatSafeDate(new Date(), reportLocale, { dateStyle: "long" })}
              </p>
            </div>
          </div>
          <Badge variant="success">
            <ShieldCheck className="size-3.5" />
            <span>Trust Gate Verified</span>
          </Badge>
        </div>

        <div className="space-y-3 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-2">
            <ProvenanceBadge type="user_data" locale={reportLocale} />
            <ProvenanceBadge type="computed" locale={reportLocale} />
            <ProvenanceBadge type="optimized" locale={reportLocale} />
            <ProvenanceBadge type="sourced" locale={reportLocale} />
          </div>
          <p className="leading-relaxed">
            {reportLocale === "ar"
              ? "يتضمن التقرير التنفيذي نتائج المحرك المالي الحتمي، مخرجات نماذج بحوث العمليات، وخطة الـ 3 خطوات الموثّقة."
              : "Executive report bundles deterministic financial engine outputs, Operations Research allocations, and your verified 3-step action plan."}
          </p>
        </div>
      </div>

      {/* Generated Reports History (hidden during print) */}
      <div className="print-hide space-y-2.5">
        {reports.length === 0 ? (
          <EmptyState
            icon={FileText}
            title={t("reports.title")}
            description={t("reports.noReports")}
          />
        ) : (
          reports.map((rep) => (
            <Card key={rep._id}>
              <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 py-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="accent" className="uppercase">
                    {rep.format}
                  </Badge>
                  <Badge variant="secondary" className="uppercase">
                    {rep.locale}
                  </Badge>
                  <CardTitle className="font-mono text-xs">
                    {rep.fileName || rep._id}
                  </CardTitle>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {formatSafeDate(rep.createdAt, uiLocale, {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleDownload(rep._id)}
                  >
                    <Download className="size-3.5" />
                    <span>{t("common.download")}</span>
                  </Button>
                  {hasPermission("report.share") && !isDemo && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleShare(rep._id)}
                    >
                      {copiedId === rep._id ? (
                        <Check className="size-3.5 text-emerald-500" />
                      ) : (
                        <Share2 className="size-3.5" />
                      )}
                      <span>
                        {copiedId === rep._id
                          ? t("reports.shareCopied")
                          : t("reports.copyShareLink")}
                      </span>
                    </Button>
                  )}
                  {!isDemo && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={async () => {
                        await reportsApi.remove(business._id, rep._id);
                        setReports((prev) => prev.filter((r) => r._id !== rep._id));
                      }}
                    >
                      <Trash2 className="size-3.5 text-muted-foreground hover:text-rose-500" />
                    </Button>
                  )}
                </div>
              </CardHeader>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
