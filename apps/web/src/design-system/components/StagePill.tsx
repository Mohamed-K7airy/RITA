import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

export type StageKey =
  | "ready"
  | "diagnostic"
  | "compute"
  | "optimization"
  | "verification";

interface StagePillProps {
  stage: StageKey;
  active?: boolean;
  className?: string;
}

export function StagePill({
  stage,
  active = false,
  className,
}: StagePillProps) {
  const { t } = useTranslation();

  return (
    <div
      className={cn(
        "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium",
        active
          ? "border-blue-200 bg-accent text-accent-foreground"
          : "border-border bg-secondary text-secondary-foreground",
        className,
      )}
    >
      <span className="relative flex size-2">
        {active && (
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand-blue opacity-75" />
        )}
        <span
          className={cn(
            "relative inline-flex size-2 rounded-full",
            active ? "bg-brand-blue" : "bg-emerald-500",
          )}
        />
      </span>
      <span>{t(`stages.${stage}`)}</span>
    </div>
  );
}
