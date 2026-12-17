import { Languages } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

export function LanguageSwitcher() {
  const { i18n, t } = useTranslation();
  const isArabic = i18n.language === "ar";
  const nextLocale = isArabic ? "en" : "ar";

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => void i18n.changeLanguage(nextLocale)}
      aria-label={t("language.switchTo")}
      className="gap-1.5"
    >
      <Languages className="size-3.5 text-brand-blue" />
      <span className="font-medium">
        {isArabic ? t("language.en") : t("language.ar")}
      </span>
    </Button>
  );
}
