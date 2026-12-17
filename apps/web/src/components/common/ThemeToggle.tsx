import { Moon, Sun } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useThemeStore } from "@/stores/themeStore";
import { cn } from "@/lib/utils";

export function ThemeToggle({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);

  const label =
    theme === "dark" ? t("theme.switchToLight") : t("theme.switchToDark");

  return (
    <Button
      type="button"
      variant="ghost"
      size={compact ? "icon" : "sm"}
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className={cn(compact ? "size-8" : "h-8 gap-1.5 text-xs", className)}
    >
      {theme === "dark" ? (
        <Sun className="size-4 text-zinc-300" />
      ) : (
        <Moon className="size-4 text-zinc-700" />
      )}
      {!compact && (
        <span>{theme === "dark" ? t("theme.lightGray") : t("theme.dark")}</span>
      )}
    </Button>
  );
}
