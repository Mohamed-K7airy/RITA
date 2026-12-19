import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Download, FileText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { reportsApi } from "@/api/services";
import type { SupportedLocale } from "@/api/types";
import { ErrorAlert } from "@/components/common/FeedbackStates";
import { LanguageToggle } from "@/components/common/LanguageToggle";
import { RitaAvatar } from "@/components/common/RitaAvatar";
import { ThemeToggle } from "@/components/common/ThemeToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatSafeDate } from "@/lib/formatters";

export function SharedReportPage() {
  const { token } = useParams();
  const { t, i18n } = useTranslation();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{
    format: string;
    locale: string;
    createdAt?: string;
    downloadUrl: string;
  } | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await reportsApi.accessShared(token);
        if (!cancelled) {
          setData({
            format: res.report?.format || res.format || "pdf",
            locale: res.report?.locale || res.locale || "en",
            createdAt: res.report?.createdAt,
            downloadUrl: res.signedUrl || res.downloadUrl || "",
          });
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Invalid or expired share link");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between border-b border-border px-6 py-4">
        <Link to="/" className="flex items-center gap-2 text-xs font-semibold">
          <RitaAvatar size="xs" />
          <span>{t("app.name")}</span>
        </Link>
        <div className="flex items-center gap-1.5">
          <ThemeToggle compact />
          <LanguageToggle />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-6">
        <div className="rounded-3xl border border-border bg-surface p-7 text-start shadow-xl">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-accent text-accent-blue">
              <FileText className="size-5" />
            </div>
            <div>
              <h1 className="text-base font-bold">{t("reports.sharedTitle")}</h1>
              <p className="text-xs text-muted-foreground">{t("app.tagline")}</p>
            </div>
          </div>

          {loading ? (
            <div className="space-y-3 py-4">
              <div className="flex gap-2">
                <Skeleton className="h-5 w-14 rounded-full" />
                <Skeleton className="h-5 w-12 rounded-full" />
                <Skeleton className="h-5 w-28" />
              </div>
              <Skeleton className="h-10 w-full rounded-full" />
            </div>
          ) : error ? (
            <ErrorAlert message={error} />
          ) : data ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="accent" className="uppercase">
                  {data.format}
                </Badge>
                <Badge variant="secondary" className="uppercase">
                  {data.locale}
                </Badge>
                {data.createdAt && (
                  <span className="font-mono text-xs text-muted-foreground">
                    {formatSafeDate(data.createdAt, locale)}
                  </span>
                )}
              </div>

              <a
                href={data.downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="block"
              >
                <Button className="w-full rounded-full">
                  <Download className="size-4" />
                  <span>{t("reports.sharedDownload")}</span>
                </Button>
              </a>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
