"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { TranslationDictionary } from "@/i18n/en";
import { CookieBanner } from "./CookieBanner";
import { CookiePreferencesModal } from "./CookiePreferencesModal";

export const COOKIE_CONSENT_KEY = "payvify_cookie_consent";
export const UI_PREFS_STORAGE_KEY = "payvify_ui_prefs";
const MAX_AGE_180_DAYS = 15552000;

export interface CookieConsentState {
  necessary: true;
  functional: boolean;
  analytics_ads: boolean;
  version: string;
  timestamp: string;
}

interface CookieConsentContextValue {
  consent: CookieConsentState;
  hasResponded: boolean;
  isModalOpen: boolean;
  acceptAll: () => void;
  rejectNonEssential: () => void;
  saveCustomPreferences: (prefs: {
    functional: boolean;
    analytics_ads: boolean;
  }) => void;
  openPreferencesModal: () => void;
  closePreferencesModal: () => void;
}

const DEFAULT_FALLBACK_CONSENT: CookieConsentState = {
  necessary: true,
  functional: false,
  analytics_ads: false,
  version: "1.0",
  timestamp: "",
};

const CookieConsentContext = createContext<CookieConsentContextValue>({
  consent: DEFAULT_FALLBACK_CONSENT,
  hasResponded: true,
  isModalOpen: false,
  acceptAll: () => {},
  rejectNonEssential: () => {},
  saveCustomPreferences: () => {},
  openPreferencesModal: () => {},
  closePreferencesModal: () => {},
});

function parseStoredConsent(
  raw: string | null | undefined,
  requiredVersion: string
): CookieConsentState | null {
  if (!raw) return null;
  try {
    const decoded = raw.startsWith("%7B") ? decodeURIComponent(raw) : raw;
    const parsed = JSON.parse(decoded) as Partial<CookieConsentState>;
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      parsed.version === requiredVersion &&
      typeof parsed.functional === "boolean" &&
      typeof parsed.analytics_ads === "boolean" &&
      typeof parsed.timestamp === "string" &&
      parsed.timestamp.length > 0
    ) {
      return {
        necessary: true,
        functional: parsed.functional,
        analytics_ads: parsed.analytics_ads,
        version: parsed.version,
        timestamp: parsed.timestamp,
      };
    }
  } catch {
    return null;
  }
  return null;
}

function persistConsentClient(next: CookieConsentState): void {
  if (typeof document === "undefined") return;
  const serialized = JSON.stringify(next);
  document.cookie = `${COOKIE_CONSENT_KEY}=${encodeURIComponent(serialized)}; Path=/; Max-Age=${MAX_AGE_180_DAYS}; SameSite=Lax`;
  try {
    window.localStorage.setItem(COOKIE_CONSENT_KEY, serialized);
    if (!next.functional) {
      window.localStorage.removeItem(UI_PREFS_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

export function CookieConsentProvider({
  children,
  cookiePolicyVersion,
  initialCookieValue,
  dict,
}: {
  children: React.ReactNode;
  cookiePolicyVersion: string;
  initialCookieValue?: string | null;
  dict: TranslationDictionary;
}) {
  const initialParsed = parseStoredConsent(
    initialCookieValue,
    cookiePolicyVersion
  );

  const [consent, setConsent] = useState<CookieConsentState>(
    () =>
      initialParsed ?? {
        necessary: true,
        functional: false,
        analytics_ads: false,
        version: cookiePolicyVersion,
        timestamp: "",
      }
  );
  const [hasResponded, setHasResponded] = useState<boolean>(
    Boolean(initialParsed)
  );
  const [hydrated, setHydrated] = useState<boolean>(false);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);

  useEffect(() => {
    setHydrated(true);
    if (initialParsed) return;
    try {
      const fromLs = window.localStorage.getItem(COOKIE_CONSENT_KEY);
      const parsedLs = parseStoredConsent(fromLs, cookiePolicyVersion);
      if (parsedLs) {
        setConsent(parsedLs);
        setHasResponded(true);
        persistConsentClient(parsedLs);
      } else {
        setHasResponded(false);
      }
    } catch {
      setHasResponded(false);
    }
  }, [cookiePolicyVersion, initialParsed]);

  const commitPreferences = useCallback(
    (functional: boolean, analytics_ads: boolean) => {
      const next: CookieConsentState = {
        necessary: true,
        functional,
        analytics_ads,
        version: cookiePolicyVersion,
        timestamp: new Date().toISOString(),
      };
      setConsent(next);
      setHasResponded(true);
      setIsModalOpen(false);
      persistConsentClient(next);
    },
    [cookiePolicyVersion]
  );

  const acceptAll = useCallback(() => {
    commitPreferences(true, true);
  }, [commitPreferences]);

  const rejectNonEssential = useCallback(() => {
    commitPreferences(false, false);
  }, [commitPreferences]);

  const saveCustomPreferences = useCallback(
    (prefs: { functional: boolean; analytics_ads: boolean }) => {
      commitPreferences(prefs.functional, prefs.analytics_ads);
    },
    [commitPreferences]
  );

  const openPreferencesModal = useCallback(() => {
    setIsModalOpen(true);
  }, []);

  const closePreferencesModal = useCallback(() => {
    setIsModalOpen(false);
  }, []);

  const contextValue = useMemo<CookieConsentContextValue>(
    () => ({
      consent,
      hasResponded,
      isModalOpen,
      acceptAll,
      rejectNonEssential,
      saveCustomPreferences,
      openPreferencesModal,
      closePreferencesModal,
    }),
    [
      consent,
      hasResponded,
      isModalOpen,
      acceptAll,
      rejectNonEssential,
      saveCustomPreferences,
      openPreferencesModal,
      closePreferencesModal,
    ]
  );

  return (
    <CookieConsentContext.Provider value={contextValue}>
      {children}
      {hydrated && !hasResponded && <CookieBanner dict={dict} />}
      <CookiePreferencesModal dict={dict} />
    </CookieConsentContext.Provider>
  );
}

export function useCookieConsent(): CookieConsentContextValue {
  return useContext(CookieConsentContext);
}
