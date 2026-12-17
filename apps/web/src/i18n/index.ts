import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "@/i18n/locales/en.json";
import ar from "@/i18n/locales/ar.json";
import type { SupportedLocale } from "@/api/contracts";

const STORAGE_KEY = "rita.locale";

function detectInitialLocale(): SupportedLocale {
  if (typeof window === "undefined") return "en";
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (saved === "ar" || saved === "en") return saved;
  return "en";
}

export function applyDocumentDirection(locale: SupportedLocale): void {
  if (typeof document === "undefined") return;
  const dir = locale === "ar" ? "rtl" : "ltr";
  document.documentElement.lang = locale;
  document.documentElement.dir = dir;
}

const initialLocale = detectInitialLocale();
applyDocumentDirection(initialLocale);

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    ar: { translation: ar },
  },
  lng: initialLocale,
  fallbackLng: "en",
  interpolation: {
    escapeValue: false,
  },
});

i18n.on("languageChanged", (lng) => {
  const normalized: SupportedLocale = lng === "ar" ? "ar" : "en";
  applyDocumentDirection(normalized);
  if (typeof window !== "undefined") {
    window.localStorage.setItem(STORAGE_KEY, normalized);
  }
});

export default i18n;
