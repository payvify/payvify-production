import { applySettingsTextDeep, type SettingsTextValues } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import { resolveLocale, type SupportedLocale } from "@/i18n";
import { getLegalBundle } from "./index";
import type { LegalLocaleBundle } from "./types";

/**
 * The legal texts with the super admin values in them. The terms quote the
 * platform fee as settings tokens ({{fee_percent}}, {{net_percent,dp2}}; see
 * src/lib/settings-text.ts), so the displayed terms state the fee configured
 * right now. Server only: getSettingsTextValues reads the runtime settings.
 */

interface RenderedBundle {
  values: SettingsTextValues;
  bundle: LegalLocaleBundle;
}

// One rendered copy per locale for each values object (the values object
// stays the same until the settings change or their 15-second cache ends).
const rendered = new Map<SupportedLocale, RenderedBundle>();

/** The legal bundle for `rawLocale` with its tokens replaced by `values` (pure). */
export function renderSettingsLegalBundle(
  rawLocale: string | null | undefined,
  values: SettingsTextValues
): LegalLocaleBundle {
  const code = resolveLocale(rawLocale);
  const cached = rendered.get(code);
  if (cached && cached.values === values) return cached.bundle;
  const bundle = applySettingsTextDeep(getLegalBundle(code), values);
  rendered.set(code, { values, bundle });
  return bundle;
}

/**
 * The legal bundle for `rawLocale` with the current super admin values
 * (server only). Use it wherever a page used getLegalBundle.
 */
export async function getSettingsLegalBundle(rawLocale?: string | null): Promise<LegalLocaleBundle> {
  return renderSettingsLegalBundle(rawLocale, await getSettingsTextValues());
}
