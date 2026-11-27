export interface LegalSection {
  id: string;
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface CookieInventoryEntry {
  name: string;
  storageType: string;
  category: string;
  purpose: string;
  duration: string;
}

export interface LocalizedLegalDocument {
  title: string;
  metaTitle: string;
  metaDescription: string;
  effectiveDateValue: string;
  intro: string;
  sections: LegalSection[];
}

export interface LocalizedCookiePolicyDocument extends LocalizedLegalDocument {
  inventoryHeading: string;
  inventoryColumns: {
    name: string;
    storageType: string;
    category: string;
    purpose: string;
    duration: string;
  };
  inventoryRows: CookieInventoryEntry[];
}

export interface LegalLocaleBundle {
  ui: {
    effectiveDateLabel: string;
    policyVersionLabel: string;
    tocHeading: string;
    printButtonLabel: string;
    openCookieSettingsButton: string;
    homeBreadcrumb: string;
    nonCustodialBadge: string;
    relatedPoliciesHeading: string;
    termsLinkLabel: string;
    privacyLinkLabel: string;
    cookiesLinkLabel: string;
  };
  terms: LocalizedLegalDocument;
  privacy: LocalizedLegalDocument;
  cookies: LocalizedCookiePolicyDocument;
}
