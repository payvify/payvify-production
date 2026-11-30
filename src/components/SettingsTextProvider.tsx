"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import {
  WRITTEN_SETTINGS_TEXT_VALUES,
  applySettingsText,
  applySettingsTextDeep,
  resolveSettingsTextValues,
  type ResolvedSettingsTextValues,
  type SettingsTextValues,
} from "@/lib/settings-text";

/**
 * The super admin values behind the settings tokens ({{fee_percent}},
 * {{invoice_expiry}}, ...; see settings-text.ts) for client components.
 *
 * The root layout reads them on the server (getSettingsTextValues) and mounts
 * <SettingsTextProvider values={...}> once; any client component below can
 * then call useSettingsText() or render <SettingsText text="..." />. Without
 * a provider the WRITTEN values are used, so a token never shows raw.
 */

const SettingsTextContext = createContext<ResolvedSettingsTextValues | null>(null);

export function SettingsTextProvider({ values, children }: { values: SettingsTextValues; children?: ReactNode }) {
  const resolved = useMemo(() => resolveSettingsTextValues(values), [values]);
  return <SettingsTextContext.Provider value={resolved}>{children}</SettingsTextContext.Provider>;
}

export interface SettingsTextApi {
  /** Every value (WRITTEN values when no provider is mounted). */
  values: ResolvedSettingsTextValues;
  /** The text with every token replaced. */
  t: (text: string) => string;
  /** The same through every string of plain data (a copy). */
  tDeep: <T>(data: T) => T;
}

export function useSettingsText(): SettingsTextApi {
  const values = useContext(SettingsTextContext) ?? WRITTEN_SETTINGS_TEXT_VALUES;
  return useMemo(
    () => ({
      values,
      t: (text: string) => applySettingsText(text, values),
      tDeep: <T,>(data: T) => applySettingsTextDeep(data, values),
    }),
    [values]
  );
}

/**
 * Renders a text with its tokens replaced: `<SettingsText text="Accept
 * {{coin_count}} coins" />`. Usable from server components too (it is a
 * client component, so it reads the provider's values).
 */
export function SettingsText({ text }: { text: string }) {
  const { t } = useSettingsText();
  return <>{t(text)}</>;
}
