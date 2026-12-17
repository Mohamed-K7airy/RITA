import { AlertTriangle, RotateCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

interface ErrorStateProps {
  title?: string;
  description?: string;
  onRetry?: () => void;
}

export function ErrorState({ title, description, onRetry }: ErrorStateProps) {
  const { t } = useTranslation();

  return (
    <Card className="border-rose-200 bg-rose-50/60">
      <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-rose-100 text-rose-700">
            <AlertTriangle className="size-4" />
          </div>
          <div className="space-y-0.5 text-start">
            <h4 className="text-sm font-semibold text-rose-950">
              {title ?? t("states.errorTitle")}
            </h4>
            <p className="text-xs text-rose-800/90">
              {description ?? t("states.errorDescription")}
            </p>
          </div>
        </div>
        {onRetry && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRetry}
            className="shrink-0 border-rose-300 bg-white text-rose-900 hover:bg-rose-50"
          >
            <RotateCw className="size-3.5" />
            <span>{t("states.retryAction")}</span>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
