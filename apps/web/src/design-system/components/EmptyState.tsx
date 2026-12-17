import type { LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  tag?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  tag,
}: EmptyStateProps) {
  const { t } = useTranslation();

  return (
    <Card className="border-dashed bg-slate-50/70">
      <CardContent className="flex flex-col items-center justify-center gap-3 px-6 py-10 text-center">
        <div className="flex size-11 items-center justify-center rounded-xl border bg-card text-brand-blue shadow-xs">
          <Icon className="size-5" />
        </div>
        <Badge variant="accent">{tag ?? t("states.emptyBadge")}</Badge>
        <div className="max-w-md space-y-1">
          <h4 className="text-sm font-semibold text-foreground">{title}</h4>
          <p
            dir="auto"
            className="text-xs leading-relaxed text-muted-foreground"
          >
            {description}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
