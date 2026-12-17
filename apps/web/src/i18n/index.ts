import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "@/i18n/locales/en.json";
import ar from "@/i18n/locales/ar.json";
import type { SupportedLocale } from "@/api/types";
import { safeGetStorage, safeSetStorage } from "@/lib/storage";

const LOCALE_KEY = "rita.locale";

function detectInitialLocale(): SupportedLocale {
  const saved = safeGetStorage(LOCALE_KEY);
  return saved === "ar" ? "ar" : "en";
}

export function applyDocumentDirection(locale: SupportedLocale): void {
  if (typeof document === "undefined") return;
  document.documentElement.lang = locale;
  document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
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
  interpolation: { escapeValue: false },
});

i18n.on("languageChanged", (lng) => {
  const normalized: SupportedLocale = lng === "ar" ? "ar" : "en";
  applyDocumentDirection(normalized);
  safeSetStorage(LOCALE_KEY, normalized);
});

export default i18n;
