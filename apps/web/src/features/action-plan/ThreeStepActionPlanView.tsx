import { useState } from "react";
import { BookOpen, CheckCircle2, ListChecks } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ActionStepCard } from "@/features/action-plan/ActionStepCard";
import { InteractiveGlossary } from "@/features/action-plan/InteractiveGlossary";
import { useActionPlanStore } from "@/stores/actionPlanStore";

type SubView = "actions" | "glossary";

export function ThreeStepActionPlanView() {
  const { t } = useTranslation();
  const plan = useActionPlanStore((s) => s.plan);
  const lastSavedAt = useActionPlanStore((s) => s.lastSavedAt);
  const setHighlightedGlossaryTermId = useActionPlanStore(
    (s) => s.setHighlightedGlossaryTermId,
  );

  const [subView, setSubView] = useState<SubView>("actions");

  const completedCount = plan.steps.filter(
    (s) => s.status === "completed",
  ).length;
  const inProgressCount = plan.steps.filter(
    (s) => s.status === "in_progress",
  ).length;
  const notStartedCount = plan.steps.filter(
    (s) => s.status === "not_started",
  ).length;
  const progressPct = Math.round((completedCount / plan.steps.length) * 100);

  const handleOpenGlossaryTerm = (termId: string) => {
    setHighlightedGlossaryTermId(termId);
    setSubView("glossary");
  };

  return (
    <div className="space-y-5 text-start">
      {/* Header + Sub-view Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              {t("plan.title")}
            </h2>
            {lastSavedAt && (
              <Badge
                variant="outline"
                className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-800"
              >
                <CheckCircle2 className="size-3" />
                <span>{t("profile.savedBadge")}</span>
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">{t("plan.subtitle")}</p>
        </div>

        <div className="inline-flex rounded-lg border bg-card p-1">
          <Button
            type="button"
            size="sm"
            variant={subView === "actions" ? "default" : "ghost"}
            onClick={() => setSubView("actions")}
            className="h-8 gap-1.5 text-xs"
          >
            <ListChecks className="size-3.5" />
            <span>{t("plan.tabs.actions")}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={subView === "glossary" ? "default" : "ghost"}
            onClick={() => setSubView("glossary")}
            className="h-8 gap-1.5 text-xs"
          >
            <BookOpen className="size-3.5" />
            <span>{t("plan.tabs.glossary")}</span>
          </Button>
        </div>
      </div>

      {/* Overall Completion Progress Card */}
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-foreground">
                {t("plan.progressTitle")}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("plan.progressSummary", {
                  completed: completedCount,
                  total: plan.steps.length,
                })}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge variant="secondary">
                {t("plan.statuses.not_started")}: {notStartedCount}
              </Badge>
              <Badge variant="accent">
                {t("plan.statuses.in_progress")}: {inProgressCount}
              </Badge>
              <Badge
                variant="outline"
                className="border-emerald-200 bg-emerald-50 text-emerald-800"
              >
                {t("plan.statuses.completed")}: {completedCount}
              </Badge>
              <span className="font-mono font-semibold tabular-nums" dir="ltr">
                {progressPct}%
              </span>
            </div>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </CardContent>
      </Card>

      {subView === "actions" ? (
        <div className="space-y-3">
          {plan.steps.map((item) => (
            <ActionStepCard
              key={item.step_id}
              item={item}
              onOpenGlossaryTerm={handleOpenGlossaryTerm}
            />
          ))}
        </div>
      ) : (
        <InteractiveGlossary />
      )}
    </div>
  );
}
