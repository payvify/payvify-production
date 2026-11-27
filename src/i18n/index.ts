import { en, type TranslationDictionary } from "./en";
import { ru } from "./ru";
import { es } from "./es";
import { fr } from "./fr";
import { de } from "./de";

export type SupportedLocale = "en" | "ru" | "es" | "fr" | "de";

export const LOCALE_COOKIE_NAME = "NEXT_LOCALE";

export const DICTIONARIES: Record<SupportedLocale, TranslationDictionary> = {
  en,
  ru,
  es,
  fr,
  de,
};

export const SUPPORTED_LOCALES: Array<{ code: SupportedLocale; label: string }> =
  [
    { code: "en", label: "EN — English" },
    { code: "ru", label: "RU — Русский" },
    { code: "es", label: "ES — Español" },
    { code: "fr", label: "FR — Français" },
    { code: "de", label: "DE — Deutsch" },
  ];

export function resolveLocale(raw?: string | null): SupportedLocale {
  if (!raw) return "en";
  const lower = raw.toLowerCase().slice(0, 2);
  if (
    lower === "en" ||
    lower === "ru" ||
    lower === "es" ||
    lower === "fr" ||
    lower === "de"
  ) {
    return lower;
  }
  return "en";
}

export function getDictionary(locale?: string | null): TranslationDictionary {
  return DICTIONARIES[resolveLocale(locale)];
}
