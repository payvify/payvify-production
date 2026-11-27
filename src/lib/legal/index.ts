import { resolveLocale, type SupportedLocale } from "@/i18n";
import type { LegalLocaleBundle } from "./types";
import { legalEn } from "./en";
import { legalRu } from "./ru";
import { legalEs } from "./es";
import { legalFr } from "./fr";
import { legalDe } from "./de";

export * from "./types";

export const LEGAL_BUNDLES: Record<SupportedLocale, LegalLocaleBundle> = {
  en: legalEn,
  ru: legalRu,
  es: legalEs,
  fr: legalFr,
  de: legalDe,
};

export function getLegalBundle(rawLocale?: string | null): LegalLocaleBundle {
  return LEGAL_BUNDLES[resolveLocale(rawLocale)];
}
