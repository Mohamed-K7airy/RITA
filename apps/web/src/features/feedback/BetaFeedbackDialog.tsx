import { useEffect, useState } from "react";
import { CheckCircle2, MessageSquarePlus, Star } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { SupportedLocale } from "@/api/contracts";
import {
  submitBetaFeedback,
  type FeedbackArea,
} from "@/api/mocks/feedbackAdapter";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/stores/uiStore";
import { trackEvent } from "@/telemetry/telemetryClient";

const AREAS: FeedbackArea[] = [
  "chat",
  "profile",
  "simulator",
  "plan",
  "reports",
  "tracking",
];

const RATINGS = [1, 2, 3, 4, 5] as const;

export function BetaFeedbackDialog() {
  const { t, i18n } = useTranslation();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";

  const isOpen = useUiStore((s) => s.isFeedbackOpen);
  const setOpen = useUiStore((s) => s.setFeedbackOpen);
  const activeTab = useUiStore((s) => s.activeTab);

  const [area, setArea] = useState<FeedbackArea>(activeTab);
  const [rating, setRating] = useState<number>(5);
  const [comment, setComment] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setArea(activeTab);
      setSubmitted(false);
    }
  }, [isOpen, activeTab]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setSubmitted(false);
    }
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await submitBetaFeedback({
        area,
        rating,
        comment: comment.trim(),
        locale,
      });
      trackEvent({
        name: "beta_feedback_submitted",
        properties: { area, rating, locale },
      });
      setComment("");
      setSubmitted(true);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader className="space-y-1.5">
          <DialogTitle className="flex items-center gap-2 text-base">
            <MessageSquarePlus className="size-4 text-brand-blue" />
            <span>{t("feedback.title")}</span>
          </DialogTitle>
          <DialogDescription>{t("feedback.subtitle")}</DialogDescription>
        </DialogHeader>

        {submitted ? (
          <div className="space-y-4 py-2 text-start">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" />
              <div className="space-y-1 text-xs">
                <p className="font-semibold text-emerald-950">
                  {t("feedback.successTitle")}
                </p>
                <p className="text-emerald-800">
                  {t("feedback.successDescription")}
                </p>
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                onClick={() => handleOpenChange(false)}
              >
                {t("app.close")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4 text-start">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-foreground">
                {t("feedback.areaLabel")}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {AREAS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setArea(key)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                      area === key
                        ? "border-brand-blue bg-accent text-accent-foreground"
                        : "border-border bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t(`nav.${key}`)}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-foreground">
                {t("feedback.ratingLabel")}
              </p>
              <div className="flex items-center gap-1.5">
                {RATINGS.map((val) => (
                  <button
                    key={val}
                    type="button"
                    aria-label={t("feedback.starOption", { count: val })}
                    aria-pressed={rating === val}
                    onClick={() => setRating(val)}
                    className={cn(
                      "flex size-9 items-center justify-center rounded-lg border transition-colors cursor-pointer",
                      val <= rating
                        ? "border-amber-300 bg-amber-50 text-amber-500"
                        : "border-border bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Star
                      className={cn(
                        "size-4",
                        val <= rating && "fill-amber-400 text-amber-500",
                      )}
                    />
                  </button>
                ))}
              </div>
            </div>

            <label className="block space-y-1 text-xs font-medium">
              <span>{t("feedback.commentLabel")}</span>
              <textarea
                rows={3}
                maxLength={500}
                dir="auto"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={t("feedback.commentPlaceholder")}
                className="w-full rounded-md border border-input bg-background p-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </label>

            <div className="flex items-center justify-end gap-2 border-t pt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleOpenChange(false)}
                disabled={isSubmitting}
              >
                {t("profile.actions.cancel")}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isSubmitting}
                onClick={() => void handleSubmit()}
              >
                {t("feedback.submitButton")}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
