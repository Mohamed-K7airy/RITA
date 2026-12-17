import { Languages } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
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
    <Button
      type="button"
      variant="ghost"
      size={compact ? "icon" : "sm"}
      onClick={() => void i18n.changeLanguage(nextLocale)}
      aria-label={t("language.switchTo")}
      title={t("language.switchTo")}
      className={cn(compact ? "size-8" : "h-8 gap-1.5 text-xs", className)}
    >
      <Languages className="size-4 text-accent-blue" />
      {!compact && (
        <span className="font-medium">{isArabic ? "EN" : "العربية"}</span>
      )}
    </Button>
  );
}
