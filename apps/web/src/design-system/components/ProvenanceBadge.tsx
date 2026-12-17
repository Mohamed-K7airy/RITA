import { useTranslation } from "react-i18next";
import type { ProvenanceType } from "@/api/contracts";
import { PROVENANCE_STYLES } from "@/design-system/tokens";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface ProvenanceBadgeProps {
  type: ProvenanceType;
  sourceRef?: string;
  asOf?: string;
  className?: string;
}

export function ProvenanceBadge({
  type,
  sourceRef,
  asOf,
  className,
}: ProvenanceBadgeProps) {
  const { t } = useTranslation();
  const style = PROVENANCE_STYLES[type];

  const badge = (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium leading-none",
        style.badgeClass,
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full shrink-0", style.dotClass)} />
      <span>{t(style.i18nKey)}</span>
    </span>
  );

  if (!sourceRef && !asOf) {
    return badge;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex cursor-help">{badge}</span>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs space-y-1">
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
