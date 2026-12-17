import { create } from "zustand";
import { safeGetStorage, safeSetStorage } from "@/lib/storage";

export type ThemeMode = "dark" | "light";

const THEME_KEY = "rita.theme";

function detectInitialTheme(): ThemeMode {
  const saved = safeGetStorage(THEME_KEY);
  return saved === "light" ? "light" : "dark";
}

export function applyThemeClass(theme: ThemeMode): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (theme === "light") {
    root.classList.remove("dark");
    root.classList.add("light");
  } else {
    root.classList.add("dark");
    root.classList.remove("light");
  }
}

const initialTheme = detectInitialTheme();
applyThemeClass(initialTheme);

interface ThemeState {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: initialTheme,
  setTheme: (theme) => {
    applyThemeClass(theme);
    safeSetStorage(THEME_KEY, theme);
    set({ theme });
  },
  toggleTheme: () => {
    const next: ThemeMode = get().theme === "dark" ? "light" : "dark";
    get().setTheme(next);
  },
}));
