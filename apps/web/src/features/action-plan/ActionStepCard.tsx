import { useState } from "react";
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock,
  Lightbulb,
  Pencil,
  Sparkles,
  Target,
  Wrench,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type {
  ActionPlanItem,
  ActionPriority,
  ActionStatus,
  SupportedLocale,
} from "@/api/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { ProvenanceBadge } from "@/design-system/components/ProvenanceBadge";
import { cn } from "@/lib/utils";
import { useActionPlanStore } from "@/stores/actionPlanStore";

const PRIORITY_STYLES: Record<ActionPriority, string> = {
  critical: "border-rose-200 bg-rose-50 text-rose-800",
  high: "border-amber-200 bg-amber-50 text-amber-800",
  medium: "border-sky-200 bg-sky-50 text-sky-800",
};

const STATUS_OPTIONS: ActionStatus[] = [
  "not_started",
  "in_progress",
  "completed",
];

interface ActionStepCardProps {
  item: ActionPlanItem;
  onOpenGlossaryTerm: (termId: string) => void;
}

export function ActionStepCard({
  item,
  onOpenGlossaryTerm,
}: ActionStepCardProps) {
  const { t, i18n } = useTranslation();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";

  const expandedStepId = useActionPlanStore((s) => s.expandedStepId);
  const isSaving = useActionPlanStore((s) => s.isSaving);
  const setExpandedStepId = useActionPlanStore((s) => s.setExpandedStepId);
  const updateStepStatus = useActionPlanStore((s) => s.updateStepStatus);
  const toggleSubStep = useActionPlanStore((s) => s.toggleSubStep);
  const updateStepDetails = useActionPlanStore((s) => s.updateStepDetails);

  const isExpanded = expandedStepId === item.step_id;

  const [isEditing, setIsEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(item.title[locale]);
  const [descDraft, setDescDraft] = useState(item.description[locale]);
  const [outcomeDraft, setOutcomeDraft] = useState(item.expected_outcome[locale]);
  const [noteDraft, setNoteDraft] = useState(item.owner_note);
  const [error, setError] = useState<string | null>(null);

  const handleStartEdit = () => {
    setTitleDraft(item.title[locale]);
    setDescDraft(item.description[locale]);
    setOutcomeDraft(item.expected_outcome[locale]);
    setNoteDraft(item.owner_note);
    setError(null);
    setExpandedStepId(item.step_id);
    setIsEditing(true);
  };

  const handleSaveEdit = async () => {
    if (!titleDraft.trim() || !descDraft.trim()) {
      setError(t("plan.validation.requiredFields"));
      return;
    }
    setError(null);
    await updateStepDetails(item.step_id, locale, {
      title: titleDraft,
      description: descDraft,
      expected_outcome: outcomeDraft,
      owner_note: noteDraft,
    });
    setIsEditing(false);
  };

  const completedSubs = item.implementation_steps.filter((s) => s.done).length;

  return (
    <Card
      className={cn(
        "transition-all",
        item.status === "completed" && "border-emerald-200/90 bg-emerald-50/20",
      )}
    >
      <CardContent className="space-y-4 p-4 sm:p-5">
        {/* Top Row: Order + Badges + Edit/Expand */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-start gap-3 text-start">
            <div
              className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold tabular-nums",
                item.status === "completed"
                  ? "bg-emerald-600 text-white"
                  : "bg-brand-navy text-white",
              )}
            >
              0{item.order}
            </div>

            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  variant="outline"
                  className={cn("text-[11px]", PRIORITY_STYLES[item.priority])}
                >
                  {t(`plan.priorities.${item.priority}`)}
                </Badge>
                <Badge variant="secondary" className="gap-1 text-[11px]">
                  <Clock className="size-3" />
                  <span>
                    {t(`plan.efforts.${item.effort}`)} ·{" "}
                    {item.estimated_duration[locale]}
                  </span>
                </Badge>
                <ProvenanceBadge type={item.provenance_type} />
              </div>

              <h3 className="text-sm font-semibold leading-snug text-foreground sm:text-base">
                {item.title[locale]}
              </h3>
              <p className="text-xs leading-relaxed text-muted-foreground sm:text-sm">
                {item.description[locale]}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {!isEditing && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={handleStartEdit}
                aria-label={t("plan.actions.editStep")}
                className="size-8 text-muted-foreground hover:text-foreground"
              >
                <Pencil className="size-3.5" />
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setExpandedStepId(isExpanded ? null : item.step_id)
              }
              className="h-8 gap-1 text-xs"
            >
              <span>
                {isExpanded
                  ? t("plan.actions.hideDetails")
                  : t("plan.actions.viewDetails")}
              </span>
              {isExpanded ? (
                <ChevronUp className="size-3.5" />
              ) : (
                <ChevronDown className="size-3.5" />
              )}
            </Button>
          </div>
        </div>

        {/* Impact + Status Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-slate-50/80 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-start text-xs">
            <Sparkles className="size-3.5 shrink-0 text-emerald-600" />
            <span className="font-medium text-foreground">
              {item.expected_impact[locale]}
            </span>
          </div>

          <div
            role="group"
            aria-label={t("plan.statusLabel")}
            className="inline-flex rounded-lg border bg-card p-0.5"
          >
            {STATUS_OPTIONS.map((statusOption) => {
              const active = item.status === statusOption;
              return (
                <button
                  key={statusOption}
                  type="button"
                  disabled={isSaving}
                  onClick={() => void updateStepStatus(item.step_id, statusOption)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                    active
                      ? statusOption === "completed"
                        ? "bg-emerald-600 text-white"
                        : statusOption === "in_progress"
                          ? "bg-brand-blue text-white"
                          : "bg-slate-700 text-white"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t(`plan.statuses.${statusOption}`)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Expanded Details / Edit Panel */}
        {isExpanded && (
          <div className="space-y-4 pt-1 text-start">
            <Separator />

            {isEditing ? (
              <div className="space-y-3 rounded-lg border bg-slate-50/70 p-4">
                <label className="block space-y-1 text-xs font-medium">
                  <span>{t("plan.edit.titleLabel")}</span>
                  <input
                    type="text"
                    dir="auto"
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>

                <label className="block space-y-1 text-xs font-medium">
                  <span>{t("plan.edit.descriptionLabel")}</span>
                  <textarea
                    rows={2}
                    dir="auto"
                    value={descDraft}
                    onChange={(e) => setDescDraft(e.target.value)}
                    className="w-full rounded-md border border-input bg-card p-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>

                <label className="block space-y-1 text-xs font-medium">
                  <span>{t("plan.details.expectedOutcome")}</span>
                  <input
                    type="text"
                    dir="auto"
                    value={outcomeDraft}
                    onChange={(e) => setOutcomeDraft(e.target.value)}
                    className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>

                <label className="block space-y-1 text-xs font-medium">
                  <span>{t("plan.edit.ownerNoteLabel")}</span>
                  <input
                    type="text"
                    dir="auto"
                    placeholder={t("plan.edit.ownerNotePlaceholder")}
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>

                {error && <p className="text-xs text-rose-600">{error}</p>}

                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsEditing(false)}
                    disabled={isSaving}
                    className="gap-1.5"
                  >
                    <X className="size-3.5" />
                    <span>{t("profile.actions.cancel")}</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleSaveEdit()}
                    disabled={isSaving}
                    className="gap-1.5"
                  >
                    <Check className="size-3.5" />
                    <span>{t("profile.actions.save")}</span>
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="space-y-1 rounded-lg border p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-rose-700">
                      {t("plan.details.problem")}
                    </p>
                    <p className="text-xs leading-relaxed text-foreground">
                      {item.problem_addressed[locale]}
                    </p>
                  </div>

                  <div className="space-y-1 rounded-lg border p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-blue">
                      {t("plan.details.recommendedAction")}
                    </p>
                    <p className="text-xs leading-relaxed text-foreground">
                      {item.recommended_action[locale]}
                    </p>
                  </div>

                  <div className="space-y-1 rounded-lg border p-3">
                    <p className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-indigo-700">
                      <Lightbulb className="size-3" />
                      <span>{t("plan.details.reasoning")}</span>
                    </p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {item.reasoning[locale]}
                    </p>
                  </div>

                  <div className="space-y-1 rounded-lg border p-3">
                    <p className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                      <Target className="size-3" />
                      <span>{t("plan.details.expectedOutcome")}</span>
                    </p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {item.expected_outcome[locale]}
                    </p>
                  </div>
                </div>

                {/* Resources + KPIs */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="space-y-2 rounded-lg border p-3">
                    <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      <Wrench className="size-3.5 text-brand-blue" />
                      <span>{t("plan.details.resources")}</span>
                    </p>
                    <ul className="list-disc space-y-1 ps-4 text-xs text-muted-foreground">
                      {item.required_resources.map((res, idx) => (
                        <li key={idx}>{res[locale]}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-2 rounded-lg border p-3">
                    <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      <BookOpen className="size-3.5 text-brand-blue" />
                      <span>{t("plan.details.kpis")}</span>
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {item.success_metrics.map((metric) => (
                        <button
                          key={metric.term_id}
                          type="button"
                          onClick={() => onOpenGlossaryTerm(metric.term_id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-accent/60 px-2.5 py-1.5 text-xs font-medium text-accent-foreground transition-colors hover:bg-accent cursor-pointer"
                        >
                          <span>{metric.label[locale]}</span>
                          <span
                            dir="ltr"
                            className="bidi-isolate font-mono text-[11px] font-semibold"
                          >
                            ({metric.target[locale]})
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Implementation Checklist */}
                <div className="space-y-2 rounded-lg border p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-foreground">
                      {t("plan.details.implementationSteps")}
                    </p>
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {completedSubs}/{item.implementation_steps.length}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {item.implementation_steps.map((sub) => (
                      <button
                        key={sub.id}
                        type="button"
                        disabled={isSaving}
                        onClick={() => void toggleSubStep(item.step_id, sub.id)}
                        className="flex w-full items-start gap-2.5 rounded-md p-1.5 text-start text-xs transition-colors hover:bg-secondary/60 cursor-pointer"
                      >
                        {sub.done ? (
                          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                        ) : (
                          <Circle className="mt-0.5 size-4 shrink-0 text-slate-400" />
                        )}
                        <span
                          className={cn(
                            "leading-relaxed",
                            sub.done
                              ? "text-muted-foreground line-through"
                              : "text-foreground",
                          )}
                        >
                          {sub.text[locale]}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {item.owner_note && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs text-amber-950">
                    <span className="font-semibold">
                      {t("plan.edit.ownerNoteLabel")}:{" "}
                    </span>
                    <span dir="auto">{item.owner_note}</span>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
