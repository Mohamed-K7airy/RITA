import { Globe } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

export function LanguageToggle({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const { i18n, t } = useTranslation();
  const isArabic = i18n.language === "ar";
  const nextLocale = isArabic ? "en" : "ar";

  return (
    <button
      type="button"
      onClick={() => void i18n.changeLanguage(nextLocale)}
      aria-label={t("language.switchTo")}
      title={t("language.switchTo")}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full border border-border bg-surface/70 text-xs font-medium text-muted-foreground transition-colors hover:border-border-strong hover:bg-surface-elevated hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
        compact ? "size-8" : "h-8 gap-1.5 px-3",
        className,
      )}
    >
      <Globe className="size-3.5 shrink-0" />
      {!compact && (
        <span className="leading-none">{isArabic ? "EN" : "العربية"}</span>
      )}
    </button>
  );
}
