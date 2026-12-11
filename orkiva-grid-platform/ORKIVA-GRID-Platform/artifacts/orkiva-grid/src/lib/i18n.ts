import { useCallback, useSyncExternalStore } from "react";

export type Language = "en" | "ar";

/** The portal shell's EN/AR switch sets <html lang>; every page follows it. */
function readLanguage(): Language {
  return typeof document !== "undefined" && document.documentElement.lang === "ar" ? "ar" : "en";
}

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang", "dir"] });
  return () => observer.disconnect();
}

export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, readLanguage, () => "en");
}

export function setDocumentLanguage(language: Language) {
  document.documentElement.lang = language;
  document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
}

/** `tr("English", "العربية")` picks the text for the current language. */
export function useTr() {
  const language = useLanguage();
  return useCallback((en: string, ar: string) => (language === "ar" ? ar : en), [language]);
}

export function formatAed(fils: number, language: Language = "en"): string {
  return new Intl.NumberFormat(language === "ar" ? "ar-AE" : "en-AE", { style: "currency", currency: "AED", minimumFractionDigits: 2 }).format(fils / 100);
}

export function formatNumber(value: number, language: Language = "en"): string {
  return new Intl.NumberFormat(language === "ar" ? "ar-AE" : "en-AE").format(value);
}

export function formatWeek(isoDate: string, language: Language = "en"): string {
  return new Intl.DateTimeFormat(language === "ar" ? "ar-AE" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${isoDate}T00:00:00Z`));
}

export function formatDateTime(iso: string, language: Language = "en"): string {
  return new Intl.DateTimeFormat(language === "ar" ? "ar-AE" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dubai" }).format(new Date(iso));
}

/** The server's error message, or a fallback. */
export function errorText(error: unknown, fallback: string): string {
  const data = (error as { data?: { error?: string; blockers?: string[] } } | null)?.data;
  if (data?.error) return data.blockers?.length ? `${data.error}: ${data.blockers.join("; ")}` : data.error;
  return fallback;
}
