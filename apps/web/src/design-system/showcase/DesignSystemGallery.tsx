import { Inbox } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { BiDiText } from "@/design-system/components/BiDiText";
import { CurrencyAmount } from "@/design-system/components/CurrencyAmount";
import { EmptyState } from "@/design-system/components/EmptyState";
import { ErrorState } from "@/design-system/components/ErrorState";
import { ProvenanceBadge } from "@/design-system/components/ProvenanceBadge";
import { WorkbenchSkeletonGrid } from "@/design-system/components/SkeletonLoaders";
import { StagePill } from "@/design-system/components/StagePill";
import { useUiStore } from "@/stores/uiStore";
import type { ProvenanceType } from "@/api/contracts";

const PROVENANCE_TYPES: ProvenanceType[] = [
  "user_data",
  "sourced",
  "computed",
  "optimized",
  "estimated",
];

export function DesignSystemGallery() {
  const { t } = useTranslation();
  const currency = useUiStore((s) => s.currency);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      <div className="space-y-1 text-start">
        <Badge variant="accent">{t("app.phaseBadge")}</Badge>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          {t("designSystem.title")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("designSystem.subtitle")}
        </p>
      </div>

      {/* 1. Typography & BiDi Numeric Isolation */}
      <Card>
        <CardHeader>
          <CardTitle>{t("designSystem.sections.typography")}</CardTitle>
          <CardDescription>
            {t("designSystem.typographyEnNote")} ·{" "}
            {t("designSystem.typographyArNote")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2 rounded-lg border bg-slate-50/70 p-4 text-start">
              <p className="text-xs font-medium text-muted-foreground">
                {t("designSystem.typographySampleTitle")}
              </p>
              <div className="flex flex-wrap items-baseline gap-4">
                <CurrencyAmount
                  value={1180}
                  currency={currency}
                  showSign
                  className="text-2xl font-bold text-emerald-700"
                />
                <CurrencyAmount
                  value={0.194}
                  kind="percent"
                  showSign
                  className="text-xl font-semibold text-brand-blue"
                />
                <CurrencyAmount
                  value={-420}
                  currency={currency}
                  className="text-lg font-medium text-rose-600"
                />
              </div>
            </div>

            <div className="space-y-2 rounded-lg border bg-slate-50/70 p-4 text-start">
              <p className="text-xs font-medium text-muted-foreground">
                {t("chat.bidiSampleLabel")}
              </p>
              <BiDiText as="p" className="text-sm leading-relaxed text-foreground">
                {t("chat.bidiSampleText")}
              </BiDiText>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. Five-Type Provenance System & Stage Pills */}
      <Card>
        <CardHeader>
          <CardTitle>{t("designSystem.sections.provenance")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2.5">
            {PROVENANCE_TYPES.map((type) => (
              <ProvenanceBadge
                key={type}
                type={type}
                sourceRef={`core/${type}`}
                asOf="2026-12-10"
              />
            ))}
          </div>
          <Separator />
          <div className="flex flex-wrap gap-2.5">
            <StagePill stage="ready" />
            <StagePill stage="diagnostic" active />
            <StagePill stage="compute" active />
            <StagePill stage="optimization" active />
            <StagePill stage="verification" />
          </div>
        </CardContent>
      </Card>

      {/* 3. Loading, Empty & Error States */}
      <Card>
        <CardHeader>
          <CardTitle>{t("designSystem.sections.states")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs font-medium text-muted-foreground">
            {t("states.loadingTitle")}
          </p>
          <WorkbenchSkeletonGrid />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <EmptyState
              icon={Inbox}
              title={t("plan.emptyTitle")}
              description={t("plan.emptyDescription")}
              tag={t("plan.sprintTag")}
            />
            <div className="flex flex-col justify-center">
              <ErrorState onRetry={() => undefined} />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 4. Responsive Split-View Architecture Spec */}
      <Card>
        <CardHeader>
          <CardTitle>{t("designSystem.sections.wireframe")}</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 text-start text-sm text-muted-foreground md:grid-cols-2">
          <div className="rounded-lg border p-4">
            <p className="font-medium text-foreground">
              {t("designSystem.splitDesktopNote")}
            </p>
          </div>
          <div className="rounded-lg border p-4">
            <p className="font-medium text-foreground">
              {t("designSystem.splitMobileNote")}
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
