import { applySettingsTextDeep, type SettingsTextValues } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import { getDictionary, resolveLocale, type SupportedLocale } from "./index";
import type { TranslationDictionary } from "./en";

/**
 * Dictionaries with the super admin values in them. The dictionaries quote
 * settings as tokens ({{fee_percent}}, {{affiliate_share,dc,sp}}, ...; see
 * src/lib/settings-text.ts), each written with the flags that keep its
 * language's number format ("0,5 %", "10,00 $"). Server code reads a
 * dictionary through getSettingsDictionary, so every string a page or a
 * client component receives already shows the current values and never a
 * raw token. Server only: getSettingsTextValues reads the runtime settings.
 */

interface RenderedDictionary {
  values: SettingsTextValues;
  dict: TranslationDictionary;
}

// One rendered copy per locale for each values object: getSettingsTextValues
// returns the same object until the settings change or its 15-second cache
// ends, so the deep copy is made once per change, not once per request.
const rendered = new Map<SupportedLocale, RenderedDictionary>();

/** The dictionary for `locale` with its tokens replaced by `values` (pure). */
export function renderSettingsDictionary(
  locale: string | null | undefined,
  values: SettingsTextValues
): TranslationDictionary {
  const code = resolveLocale(locale);
  const cached = rendered.get(code);
  if (cached && cached.values === values) return cached.dict;
  const dict = applySettingsTextDeep(getDictionary(code), values);
  rendered.set(code, { values, dict });
  return dict;
}

/**
 * The dictionary for `locale` with the current super admin values (server
 * only). Use it wherever a page used getDictionary.
 */
export async function getSettingsDictionary(locale?: string | null): Promise<TranslationDictionary> {
  return renderSettingsDictionary(locale, await getSettingsTextValues());
}
