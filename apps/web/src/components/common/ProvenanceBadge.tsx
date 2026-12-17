import { useTranslation } from "react-i18next";
import type { ProvenanceType, SupportedLocale } from "@/api/types";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { PROVENANCE_STYLES } from "@/lib/taxonomy";
import { cn } from "@/lib/utils";

interface ProvenanceBadgeProps {
  type: ProvenanceType;
  sourceRef?: string;
  asOf?: string;
  locale?: SupportedLocale;
  className?: string;
}

export function ProvenanceBadge({
  type,
  sourceRef,
  asOf,
  locale,
  className,
}: ProvenanceBadgeProps) {
  const { t, i18n } = useTranslation();
  const tr = locale ? i18n.getFixedT(locale) : t;
  const style = PROVENANCE_STYLES[type] ?? PROVENANCE_STYLES.user_data;

  const badge = (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium leading-none",
        style.badgeClass,
        className,
      )}
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", style.dotClass)} />
      <span>{tr(style.i18nKey)}</span>
    </span>
  );

  if (!sourceRef && !asOf) return badge;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          className="inline-flex cursor-help rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {badge}
        </span>
      </TooltipTrigger>
      <TooltipContent className="space-y-1">
        {sourceRef && <p className="font-medium">{sourceRef}</p>}
        {asOf && (
          <p className="font-mono text-[11px] opacity-80" dir="ltr">
            {asOf}
          </p>
        )}
      </TooltipContent>
    </Tooltip>
  );
}
