/**
 * The interface text in every language. A string that states a super admin
 * setting writes it as a settings token ({{fee_percent}}, {{affiliate_share}},
 * {{affiliate_min_payout,dp2}}; see src/lib/settings-text.ts), with the flags
 * that keep the language's own format: "0,5 %" is {{fee_percent,dc,sp}},
 * "10,00 $" is {{affiliate_min_payout,dp2,dc,sp}}. Pages read a dictionary
 * through getSettingsDictionary (src/i18n/server.ts), which puts the current
 * values in, so a token never reaches a visitor.
 */
export interface TranslationDictionary {
  localeName: string;
  nav: {
    features: string;
    docs: string;
    woocommerce: string;
    security: string;
    blog: string;
    glossary: string;
    status: string;
    editorialPolicy: string;
    about: string;
    terms: string;
    privacy: string;
    cookies: string;
    cookieSettings: string;
    login: string;
    register: string;
    dashboard: string;
    admin: string;
    logout: string;
    solutions: string;
    guides: string;
    noKyc: string;
    contact: string;
    /** The /integrations hub, in the header (desktop and mobile). */
    integrations: string;
  };
  heroDiagram: {
    modeLayer2: string;
    modeSolana: string;
    modeDirectLink: string;
    pauseMotion: string;
    playMotion: string;
    buyerTitle: string;
    buyerSubtitle: string;
    routerTitle: string;
    routerSubtitle: string;
    directTitle: string;
    directSubtitle: string;
    merchantTitle: string;
    merchantSubtitle: string;
    feeTitle: string;
    feeSubtitle: string;
    pillZeroCustody: string;
    pillNoPool: string;
    pillZeroChargebacks: string;
    pillNoKyc: string;
    settlementTimeLabel: string;
    networkGasLabel: string;
  };
  hero: {
    badge: string;
    title: string;
    subtitle: string;
    ctaPrimary: string;
    ctaSecondary: string;
    statFeeLabel: string;
    statCustodyLabel: string;
    statFinalityLabel: string;
    statChargebackLabel: string;
  };
  homeBento: {
    eyebrow: string;
    heading: string;
    subheading: string;
    custodyTitle: string;
    custodyDesc: string;
    custodyHeldLabel: string;
    noKycTitle: string;
    noKycDesc: string;
    noKycPill1: string;
    noKycPill2: string;
    noKycPill3: string;
    rpcTitle: string;
    rpcDesc: string;
    apiTitle: string;
    apiDesc: string;
    profileTitle: string;
    profileDesc: string;
    chargebackTitle: string;
    chargebackDesc: string;
    viewAllArticles: string;
  };
  processorMatrix: {
    archEyebrow: string;
    archHeading: string;
    archSubheading: string;
    eyebrow: string;
    heading: string;
    subheading: string;
    filterGroupLabel: string;
    filterAll: string;
    filterCrypto: string;
    filterFiat: string;
    criterionCol: string;
    recommendedBadge: string;
    rowFee: string;
    rowCustody: string;
    rowKyc: string;
    rowSettlement: string;
    rowChains: string;
    rowChargebacks: string;
    rowOps: string;
    footnote: string;
    ctaGateways: string;
    ctaCustody: string;
  };
  calculator: {
    heading: string;
    subheading: string;
    monthlyVolume: string;
    directVolumeInputLabel: string;
    avgOrderValue: string;
    legacyCardLabel: string;
    custodialCryptoLabel: string;
    wireCrossBorderLabel: string;
    payvifyLabel: string;
    payvifySubnote: string;
    cardSubnote: string;
    wireSubnote: string;
    annualSavingsLabel: string;
    annualSavingsVsWiresLabel: string;
    monthlySavingsLabel: string;
  };
  checkout: {
    awaitingPayment: string;
    confirmingOnChain: string;
    paymentConfirmed: string;
    invoiceExpired: string;
    payWithWallet: string;
    directTransferTab: string;
    routerSplitTab: string;
    amountToPay: string;
    networkLabel: string;
    recipientLabel: string;
    expiresIn: string;
    copyAddress: string;
    copyAmount: string;
    copied: string;
    returnToStore: string;
    nonCustodialNotice: string;
    clientEntersAmountTitle: string;
    clientEntersAmountHint: string;
    lockAmountButton: string;
  };
  dashboard: {
    modeFreelancer: string;
    modeDeveloper: string;
    onboardingTitle: string;
    onboardingDesc: string;
    useFreelancerBtn: string;
    useDeveloperBtn: string;
    dismissBanner: string;
    quickGeneratorTitle: string;
    quickGeneratorSubtitle: string;
    fixedAmountTab: string;
    openAmountTab: string;
    serviceMemoLabel: string;
    createPaymentLinkBtn: string;
    downloadQrPngBtn: string;
    publicProfileTitle: string;
    bioLabel: string;
    saveBioBtn: string;
    accountingTitle: string;
    exportCsvBtn: string;
    colDateMemo: string;
    colGross: string;
    colPlatformFee: string;
    colNetReceived: string;
    colTxExplorer: string;
    devSuiteTitle: string;
    inspectPayloadBtn: string;
    resendWebhookBtn: string;
    apiDocsShortcut: string;
  };
  /**
   * Steps 1 to 3 of the dashboard checklist. Step 4 ("First payment received")
   * is written in OnboardingChecklist.tsx itself.
   */
  onboardingChecklist: {
    heading: string;
    subheading: string;
    progressLabel: string;
    readyBadge: string;
    collapseBtn: string;
    expandBtn: string;
    dismissBtn: string;
    step1Title: string;
    step1Desc: string;
    step2Title: string;
    step2Desc: string;
    step3Title: string;
    step3Desc: string;
  };
  /** The public /@username page; its other labels are written in PublicProfileClient.tsx. */
  publicProfile: {
    verifiedBadge: string;
    noteLabel: string;
    payNowBtn: string;
  };
  auth: {
    signInTitle: string;
    signInSubtitle: string;
    registerTitle: string;
    registerSubtitle: string;
    usernameLabel: string;
    passwordLabel: string;
    personalKeyLabel: string;
    emailOptionalLabel: string;
    payoutWalletLabel: string;
    signInButton: string;
    createAccountButton: string;
    twoFaTitle: string;
    twoFaPrompt: string;
    verifyOtpButton: string;
  };
  cookieConsent: {
    bannerTitle: string;
    bannerDescription: string;
    acceptAllBtn: string;
    rejectNonEssentialBtn: string;
    customizeBtn: string;
    modalTitle: string;
    modalSubtitle: string;
    necessaryTitle: string;
    necessaryBadge: string;
    necessaryDesc: string;
    functionalTitle: string;
    functionalDesc: string;
    analyticsAdsTitle: string;
    analyticsAdsDesc: string;
    savePreferencesBtn: string;
    closeBtn: string;
    policyLinkText: string;
  };
  glossary: {
    badge: string;
    heading: string;
    subheading: string;
    searchPlaceholder: string;
    filterAll: string;
    filterBeginner: string;
    filterIntermediate: string;
    filterExpert: string;
    jumpToLabel: string;
    noResults: string;
  };
  contact: {
    badge: string;
    heading: string;
    subheading: string;
    formTitle: string;
    formSubtitle: string;
    nameLabel: string;
    emailLabel: string;
    emailHint: string;
    categoryLabel: string;
    catTechnical: string;
    catIntegration: string;
    catSecurity: string;
    catPrivacy: string;
    catPartnership: string;
    subjectLabel: string;
    messageLabel: string;
    messageHint: string;
    submitBtn: string;
    submittingBtn: string;
    successTitle: string;
    successDesc: string;
    sendAnotherBtn: string;
    errorRequiredName: string;
    errorInvalidEmail: string;
    errorRequiredSubject: string;
    errorRequiredMessage: string;
  };
  adminTabs: {
    amlTab: string;
    inboxTab: string;
    amlPolicyHeading: string;
    inboxHeading: string;
  };
  guides: {
    badge: string;
    heading: string;
    subheading: string;
    startHereBadge: string;
    startHereTitle: string;
    startHereDesc: string;
    startHereCta: string;
    searchPlaceholder: string;
    filterAllLevels: string;
    levelBeginner: string;
    levelIntermediate: string;
    levelAdvanced: string;
    levelExpert: string;
    filterAllTracks: string;
    track1Title: string;
    track1Desc: string;
    track2Title: string;
    track2Desc: string;
    track3Title: string;
    track3Desc: string;
    track4Title: string;
    track4Desc: string;
    comingNextBadge: string;
    guidesCountSuffix: string;
    stepsSuffix: string;
    minReadSuffix: string;
    readPlaybookCta: string;
    noGuidesMatch: string;
    prevGuideLabel: string;
    nextGuideLabel: string;
    continueToTrack2: string;
    continueToTrack3: string;
    continueToTrack4: string;
    curriculumCompleteLabel: string;
  };
  blogHub: {
    badge: string;
    heading: string;
    subheading: string;
    searchPlaceholder: string;
    allCategories: string;
    crossHubBadge: string;
    crossHubText: string;
    crossHubCta: string;
    paginationAriaLabel: string;
    prevPage: string;
    nextPage: string;
    pageLabel: string;
    showingLabel: string;
    ofLabel: string;
    readArticleCta: string;
    noArticlesMatch: string;
  };
  adminAutoDrip: {
    scheduleHeading: string;
    publishNowBtn: string;
    autoDripBtn: string;
    statusAll: string;
    statusLive: string;
    statusScheduled: string;
    statusDraft: string;
    filterAriaLabel: string;
    searchArticlesPlaceholder: string;
    nextReleaseLabel: string;
    noFilteredArticles: string;
  };
  affiliates: {
    referralCodeOptionalLabel: string;
    adminTabLabel: string;
    dashboardTab: string;
    panelHeading: string;
    panelSubheading: string;
    programTermsLink: string;
    landingLinkLabel: string;
    directSignupLinkLabel: string;
    copyLinkBtn: string;
    statClicks: string;
    statMerchants: string;
    statShareRate: string;
    statUnpaid: string;
    statLifetime: string;
    thresholdLabel: string;
    thresholdReadyBadge: string;
    payoutSettingsTitle: string;
    payoutSettingsDesc: string;
    payoutNetworkLabel: string;
    payoutAssetLabel: string;
    payoutAddressLabel: string;
    savePayoutBtn: string;
    savedSuccess: string;
    commissionLedgerHeading: string;
    payoutHistoryHeading: string;
    emptyCommissions: string;
    emptyPayouts: string;
    heroBadge: string;
    heroTitle: string;
    heroSubtitle: string;
    heroCtaPrimary: string;
    heroCtaSecondary: string;
    calcHeading: string;
    calcSubheading: string;
    calcMerchantsLabel: string;
    calcVolumeLabel: string;
    calcGrossVolumeLabel: string;
    calcMonthlyShareLabel: string;
    calcAnnualShareLabel: string;
  };
  footer: {
    tagline: string;
    productHeading: string;
    solutionsHeading: string;
    networksAssetsHeading: string;
    trustHeading: string;
    developersHeading: string;
    merchantOnboarding: string;
    merchantDashboard: string;
    wooPlugin: string;
    affiliatesLink: string;
    researchBlog: string;
    guidesLink: string;
    glossaryLink: string;
    noKycComplianceLink: string;
    contactLink: string;
    securityArch: string;
    networkStatus: string;
    aboutPlatform: string;
    editorialPolicy: string;
    termsLink: string;
    privacyLink: string;
    cookiesLink: string;
    cookieSettingsBtn: string;
    apiReference: string;
    /** The /integrations hub, in the footer's resources column. */
    integrationsLink: string;
    nonCustodialDisclaimer: string;
    rightsReserved: string;
  };
}

export const en: TranslationDictionary = {
  localeName: "English",
  nav: {
    features: "Architecture",
    docs: "API Docs",
    woocommerce: "WooCommerce",
    security: "Security",
    blog: "Research Blog",
    glossary: "Glossary",
    status: "Status",
    editorialPolicy: "Editorial Policy",
    about: "About",
    terms: "Terms",
    privacy: "Privacy",
    cookies: "Cookies",
    cookieSettings: "Cookie Settings",
    login: "Sign In",
    register: "Start Accepting Crypto",
    dashboard: "Dashboard",
    admin: "Super Admin",
    logout: "Sign Out",
    solutions: "Solutions",
    guides: "Guides",
    noKyc: "No-KYC & AML",
    contact: "Contact",
    integrations: "Integrations",
  },
  heroDiagram: {
    modeLayer2: "EVM Layer-2 Router",
    modeSolana: "Solana (~0.4s)",
    modeDirectLink: "Direct /@username",
    pauseMotion: "Pause animation",
    playMotion: "Play animation",
    buyerTitle: "Buyer Wallet",
    buyerSubtitle: "USDC · USDT · SOL · BTC",
    routerTitle: "PayvifyRouter",
    routerSubtitle: "Non-Custodial · Atomic Execution",
    directTitle: "Direct /@username",
    directSubtitle: "Deterministic P2P Verification",
    merchantTitle: "Merchant Wallet",
    merchantSubtitle: "Instant Direct Settlement",
    feeTitle: "Protocol Fee",
    feeSubtitle: "Flat Routing · <=5% Cap",
    pillZeroCustody: "Zero Fund Custody",
    pillNoPool: "No Holding Pool",
    pillZeroChargebacks: "Zero Chargebacks",
    pillNoKyc: "No KYC / No KYB Signup",
    settlementTimeLabel: "Finality",
    networkGasLabel: "Avg Gas",
  },
  hero: {
    badge: "Non-custodial crypto payment gateway for merchants",
    title: "Accept USDC, USDT, SOL & BTC Globally with Zero Custody and {{fee_percent}} Routing",
    subtitle:
      "Route payments directly from customer wallets into your merchant treasury across Base, Solana, Bitcoin, TRON, Polygon, Arbitrum, BNB Smart Chain, Litecoin and Dogecoin. Zero chargebacks, zero rolling reserves, zero KYC lockups.",
    ctaPrimary: "Create Merchant Account",
    ctaSecondary: "Explore REST API & Webhooks",
    statFeeLabel: "Flat Atomic Fee (Max 5% Cap in Solidity)",
    statCustodyLabel: "Custody Risk — Funds Settle Directly",
    statFinalityLabel: "Layer-2 & Solana Settlement Finality",
    statChargebackLabel: "Chargebacks or Rolling Reserves",
  },
  homeBento: {
    eyebrow: "2026 Non-Custodial Payment Infrastructure",
    heading: "Sovereign Settlement Engineered Without Custodial Bottlenecks",
    subheading:
      "Every layer of Payvify is architected to eliminate intermediary fund holds, legacy card disputes, and single-endpoint RPC downtime.",
    custodyTitle: "Zero-Custody Atomic Smart Contract Split",
    custodyDesc:
      "PayvifyRouter.sol routes {{net_percent}} of gross stablecoins directly into your 0x hardware or multisig treasury and {{fee_percent}} to the protocol in one atomic EVM transaction.",
    custodyHeldLabel: "Custodial Balance Held by Payvify",
    noKycTitle: "No-KYC / No-KYB Onboarding + Real AML Hygiene",
    noKycDesc:
      "Open your merchant account in about a minute without document queues, while automated sanctions and exploit screening checks the wallets involved.",
    noKycPill1: "60s Self-Serve Signup",
    noKycPill2: "OFAC & Exploit Screening",
    noKycPill3: "CPA-Ready CSV Tax Ledgers",
    rpcTitle: "Multi-RPC Failover",
    rpcDesc:
      "Encrypted primary and secondary RPC node pools with automatic circuit breakers across Base, Solana, Bitcoin, Polygon, Arbitrum, and BNB Chain.",
    apiTitle: "1-Click WooCommerce & REST API",
    apiDesc:
      "Create invoices with POST /api/v1/invoices, verify HMAC-SHA256 webhooks, or install the WooCommerce plugin or another store plugin.",
    profileTitle: "Public /@username Payment Profiles",
    profileDesc:
      "Share clean payment links and print-ready PDF invoice QR codes with fixed or client-entered USD amounts.",
    chargebackTitle: "Zero Chargebacks or Rolling Holds",
    chargebackDesc:
      "Cryptographic block finality eliminates $15-$25 dispute fees, friendly fraud reversals, and 180-day frozen reserves.",
    viewAllArticles: "View All Research Articles",
  },
  processorMatrix: {
    archEyebrow: "First-Principles Multi-Chain Settlement",
    archHeading: "Built From First Principles: Direct-to-Wallet Multi-Chain Architecture",
    archSubheading:
      "Every Payvify invoice routes directly from the buyer's wallet into your self-custodied EVM, Solana, or Bitcoin treasury—with zero intermediate balances, zero sweep delays, and zero server maintenance.",
    eyebrow: "Verifiable 2026 Processor Benchmark",
    heading: "Payvify vs. Crypto Gateways & Traditional Fiat Processors",
    subheading:
      "Factual side-by-side comparison of public processing rates, custody models, KYB onboarding requirements, settlement latency, and supported blockchain rails.",
    filterGroupLabel: "Filter payment processors by category",
    filterAll: "All Processors (7)",
    filterCrypto: "Crypto Gateways (6)",
    filterFiat: "Traditional Fiat",
    criterionCol: "Architecture Dimension",
    recommendedBadge: "Direct Router",
    rowFee: "Standard Processing Fee",
    rowCustody: "Fund Custody Model",
    rowKyc: "KYC / KYB & AML Hygiene",
    rowSettlement: "Settlement Speed",
    rowChains: "Supported Chains & Rails",
    rowChargebacks: "Chargebacks & Reserves",
    rowOps: "Infrastructure & Ops",
    footnote:
      "Figures for other provider types are typical published ranges, not quotes. Actual pricing, FX spreads and settlement terms vary by provider, plan, jurisdiction and payout currency.",
    ctaGateways: "Full Gateway Comparison",
    ctaCustody: "Non-Custodial vs. Custodial",
  },
  calculator: {
    heading: "Interactive {{fee_percent}} Fee & Cross-Border Savings Comparator",
    subheading:
      "Adjust your monthly payment volume via slider or direct input to compare Payvify {{fee_percent}} atomic routing against 2.9% + $0.30 card processors and ~4.5% international wire gateways.",
    monthlyVolume: "Monthly Payment Volume (USD)",
    directVolumeInputLabel: "Enter exact monthly USD volume",
    avgOrderValue: "Average Order Size",
    legacyCardLabel: "Card Processors (2.9% + $0.30)",
    custodialCryptoLabel: "Custodial Crypto Gateway (1.5%)",
    wireCrossBorderLabel: "International Wires / FX (~4.5%)",
    payvifyLabel: "Payvify Non-Custodial Router ({{fee_percent}})",
    payvifySubnote: "Instant direct-to-wallet settlement · Zero chargebacks",
    cardSubnote: "Rolling reserves + $15-$25 chargeback exposure",
    wireSubnote: "2-5 business day settlement delay + FX spread",
    annualSavingsLabel: "Annual Net Savings vs. Card Processors",
    annualSavingsVsWiresLabel: "Annual Savings vs. Cross-Border Wires",
    monthlySavingsLabel: "Monthly Net Margin Retained",
  },
  checkout: {
    awaitingPayment: "Awaiting On-Chain Payment",
    confirmingOnChain: "Confirming Block Finality",
    paymentConfirmed: "Payment Settled On-Chain",
    invoiceExpired: "Invoice Window Expired",
    payWithWallet: "Pay Instantly with Web3 Wallet",
    directTransferTab: "QR / Direct Wallet Transfer",
    routerSplitTab: "1-Click Web3 Wallet",
    amountToPay: "Exact Amount Due",
    networkLabel: "Settlement Network",
    recipientLabel: "Recipient Address",
    expiresIn: "Rate & Invoice Valid For",
    copyAddress: "Copy Address",
    copyAmount: "Copy Exact Amount",
    copied: "Copied",
    returnToStore: "Return to Merchant Store",
    nonCustodialNotice:
      "Non-custodial settlement verified on-chain across EVM, Solana, and Bitcoin. Funds route directly to the merchant payout wallet.",
    clientEntersAmountTitle: "Enter Payment Amount",
    clientEntersAmountHint:
      "Specify the USD amount to lock your exact stablecoin invoice and generate payment instructions.",
    lockAmountButton: "Confirm Amount & Continue to Payment",
  },
  dashboard: {
    modeFreelancer: "Freelancer (No-Code)",
    modeDeveloper: "Developer & Stores",
    onboardingTitle: "Select Your Primary Workspace Workflow",
    onboardingDesc:
      "Both modes share the exact same wallets, invoices, and {{fee_percent}} non-custodial router. Switch in 1 click anytime.",
    useFreelancerBtn: "Start in Freelancer Mode (No-Code)",
    useDeveloperBtn: "Start in Developer & Store Mode",
    dismissBanner: "Dismiss",
    quickGeneratorTitle: "Invoice link and QR code",
    quickGeneratorSubtitle:
      "Create a one-off invoice with a fixed price or an amount the client enters, then share its link or put its QR code on a PDF invoice.",
    fixedAmountTab: "Fixed Price",
    openAmountTab: "Client Enters Amount",
    serviceMemoLabel: "Service Description / Invoice Memo",
    createPaymentLinkBtn: "Create invoice link",
    downloadQrPngBtn: "Download QR for PDF Invoice",
    publicProfileTitle: "Public Freelancer Payment Page",
    bioLabel: "Public Bio & Services Tagline",
    saveBioBtn: "Save Public Bio",
    accountingTitle: "Net Income & Accounting Ledger",
    exportCsvBtn: "Export CSV",
    colDateMemo: "Date & Memo",
    colGross: "Gross Payment",
    colPlatformFee: "Platform Fee",
    colNetReceived: "Net in Wallet",
    colTxExplorer: "Explorer Receipt",
    devSuiteTitle: "B2B Store & API Integration Suite",
    inspectPayloadBtn: "Inspect JSON",
    resendWebhookBtn: "Resend Webhook",
    apiDocsShortcut: "REST API v1 Docs",
  },
  onboardingChecklist: {
    heading: "Merchant Quick Start Checklist",
    subheading:
      "Live readiness status computed directly from your non-custodial account, payout wallets, and invoice ledger.",
    progressLabel: "steps completed",
    readyBadge: "Ready to Accept Crypto",
    collapseBtn: "Collapse",
    expandBtn: "View Steps",
    dismissBtn: "Dismiss",
    step1Title: "Account Created & Personal API Key Ready",
    step1Desc: "Authenticated with triple-credential vault protection.",
    step2Title: "Payout EVM Wallet Configured",
    step2Desc: "Valid 0x destination wallet linked for instant settlement.",
    step3Title: "Payment Link, Public Bio, or Store Ready",
    step3Desc: "Customize your /@username bio, create a store, or generate an invoice.",
  },
  publicProfile: {
    verifiedBadge: "Verified Freelancer",
    noteLabel: "Invoice Reference or Client Note (Optional)",
    payNowBtn: "Proceed to Instant Crypto Checkout",
  },
  auth: {
    signInTitle: "Sign In to Merchant Console",
    signInSubtitle:
      "Triple-credential authentication protects your store webhooks and payout configurations.",
    registerTitle: "Deploy Your Non-Custodial Merchant Account",
    registerSubtitle:
      "Start accepting USDC and USDT across 6 networks in under 60 seconds. No corporate onboarding waitlists.",
    usernameLabel: "Account Username",
    passwordLabel: "Master Password",
    personalKeyLabel: "Personal Access API Key (pvf_user_...)",
    emailOptionalLabel: "Recovery Email (Optional — Encrypted via AES-256-GCM)",
    payoutWalletLabel: "Default EVM Payout Wallet (0x...)",
    signInButton: "Sign In to Console",
    createAccountButton: "Generate Merchant Account & Access Key",
    twoFaTitle: "Two-Factor Verification Required",
    twoFaPrompt:
      "Enter the 6-digit verification code sent via Telegram (or printed to your local server terminal).",
    verifyOtpButton: "Verify 6-Digit Code",
  },
  cookieConsent: {
    bannerTitle: "Privacy & Cookie Controls (Zero Tracking by Default)",
    bannerDescription:
      "Payvify uses strictly necessary cookies for session security and your NEXT_LOCALE language choice. Optional UI preferences and third-party sponsored ad slots remain off unless you opt in.",
    acceptAllBtn: "Accept All",
    rejectNonEssentialBtn: "Reject Non-Essential",
    customizeBtn: "Customize Preferences",
    modalTitle: "Granular Cookie & Storage Preferences",
    modalSubtitle:
      "Control how Payvify stores optional preferences and gates third-party advertising slots under GDPR and the EU ePrivacy Directive.",
    necessaryTitle: "Strictly Necessary Cookies",
    necessaryBadge: "Always Active",
    necessaryDesc:
      "Required for authenticated merchant sessions (payvify_session), your explicit language selection (NEXT_LOCALE), and storing your consent state (payvify_cookie_consent).",
    functionalTitle: "Functional & UX Preferences",
    functionalDesc:
      "Remembers non-essential workspace conveniences in localStorage (payvify_ui_prefs), such as collapsing the Quick Start onboarding checklist.",
    analyticsAdsTitle: "Analytics & Advertising Cookies",
    analyticsAdsDesc:
      "Allows consent-gated third-party crypto ad slots (requires_consent = 1) to render. When disabled, third-party ad scripts are strictly blocked.",
    savePreferencesBtn: "Save Selected Preferences",
    closeBtn: "Cancel",
    policyLinkText: "Read Full Cookie Policy",
  },
  glossary: {
    badge: "Web3 Payment Knowledge Base",
    heading: "Non-Custodial Crypto Payments Glossary (A-Z)",
    subheading:
      "25 concise, technically verified definitions spanning Beginner fundamentals to Expert smart contract routing and cryptographic webhook security.",
    searchPlaceholder: "Search terms (e.g., Atomic Split, USDC, HMAC, Mempool)...",
    filterAll: "All Terms",
    filterBeginner: "Beginner",
    filterIntermediate: "Intermediate",
    filterExpert: "Expert",
    jumpToLabel: "A-Z Index",
    noResults: "No glossary definitions matched your search or difficulty filter.",
  },
  contact: {
    badge: "Direct Engineering & Compliance Desk",
    heading: "Contact Payvify Support, Integration & Security",
    subheading:
      "Connect directly with protocol engineers for REST API v1 and WooCommerce onboarding, responsible security disclosures, or GDPR inquiries.",
    formTitle: "Send a Direct Message to Our Team",
    formSubtitle:
      "Every inquiry is persisted directly to our support desk and routed to the appropriate engineering or compliance specialist.",
    nameLabel: "Your Name or Organization",
    emailLabel: "Reply Email Address",
    emailHint: "Format: name@domain.com — used strictly to reply to your ticket",
    categoryLabel: "Department / Category",
    catTechnical: "Technical Support & Checkout Troubleshooting",
    catIntegration: "Merchant API & WooCommerce Integration",
    catSecurity: "Security & Responsible Vulnerability Disclosure",
    catPrivacy: "Privacy, GDPR & Data Protection",
    catPartnership: "Enterprise Volume & Ecosystem Partnerships",
    subjectLabel: "Subject",
    messageLabel: "Message Details",
    messageHint:
      "Include relevant network, invoice ID, or integration context (never share private keys or seed phrases).",
    submitBtn: "Submit Inquiry",
    submittingBtn: "Sending...",
    successTitle: "Inquiry Logged Successfully",
    successDesc:
      "Your message has been recorded in our support queue. Our team will reply to your email address.",
    sendAnotherBtn: "Send Another Inquiry",
    errorRequiredName: "Please enter your name (at least 2 characters).",
    errorInvalidEmail: "Enter a valid email address in the format you@example.com.",
    errorRequiredSubject: "Please enter a brief subject (at least 3 characters).",
    errorRequiredMessage:
      "Please include at least 10 characters describing your request.",
  },
  adminTabs: {
    amlTab: "AML & Compliance",
    inboxTab: "Inbox / Messages",
    amlPolicyHeading: "AML Screening Enforcement Policy",
    inboxHeading: "Support, Integration & Compliance Inbox",
  },
  guides: {
    badge: "Step-by-Step Operational Playbooks · Dual Peer-Reviewed",
    heading: "Crypto Payment Implementation & Operations Hub",
    subheading:
      "Actionable, verification-driven playbooks taking you from setting up your very first non-custodial 0x wallet to automating WooCommerce orders, replacing 5% SWIFT wires, and exporting CPA-ready ledgers.",
    startHereBadge: "Start Here · Beginner Path",
    startHereTitle:
      "New to Self-Custody? Start With Guide #1: Setting Up Your First Non-Custodial Wallet",
    startHereDesc:
      "Learn the exact difference between your public 0x payout address and 12-word recovery phrase, verify multi-chain compatibility across Base and Polygon, and receive your first payment in 5 minutes without code.",
    startHereCta: "Begin Guide #1",
    searchPlaceholder:
      "Search playbooks (e.g., Wallet Setup, WooCommerce, USDC, Gas Fees, Tax CSV)...",
    filterAllLevels: "All Levels",
    levelBeginner: "Complete Beginner",
    levelIntermediate: "Intermediate",
    levelAdvanced: "Advanced",
    levelExpert: "Expert",
    filterAllTracks: "Show All Learning Tracks",
    track1Title: "Track 1: Complete Beginner Fundamentals",
    track1Desc:
      "Zero prior crypto experience required: 0x wallets, seed security, USDC/EURC pegs, Layer-2 gas, and your first 5-minute payment.",
    track2Title: "Track 2: Freelancers, Agencies & E-Commerce",
    track2Desc:
      "Operational playbooks for WooCommerce stores, cross-border retainers, /@username profiles, CPA CSV bookkeeping, and refund SOPs.",
    track3Title: "Track 3: Developer & API Integrations",
    track3Desc:
      "Programmatic REST API v1 invoice lifecycles, HMAC-SHA256 webhook verification, and Multi-RPC architecture.",
    track4Title: "Track 4: Enterprise Security & Architecture",
    track4Desc:
      "PayvifyRouter.sol Solidity invariants, Safe multisig governance, and automated sanctions/exploit screening.",
    comingNextBadge: "Docs Live",
    guidesCountSuffix: "guides",
    stepsSuffix: "steps",
    minReadSuffix: "min",
    readPlaybookCta: "Open Playbook",
    noGuidesMatch:
      "No operational guides matched your current search or difficulty filter.",
    prevGuideLabel: "Previous Guide",
    nextGuideLabel: "Next Guide",
    continueToTrack2: "Continue to Track 2: Merchants",
    continueToTrack3: "Continue to Track 3: Developers",
    continueToTrack4: "Continue to Track 4: Enterprise Security",
    curriculumCompleteLabel: "Complete Curriculum Hub",
  },
  blogHub: {
    badge: "Peer-Reviewed Fintech & Security Library",
    heading: "Non-Custodial Payment Economics & Cryptographic Research",
    subheading:
      "Answer-first financial benchmarks and architectural analyses comparing global card interchange, FX spreads, and SWIFT wires against {{fee_percent}} Layer-2 stablecoin settlement.",
    searchPlaceholder:
      "Search research (e.g., Interchange, SWIFT, Friendly Fraud, EURC, PayvifyRouter)...",
    allCategories: "All",
    crossHubBadge: "Hands-On Operational Playbooks",
    crossHubText:
      "Looking for hands-on technical tutorials? Browse our step-by-step guides, from complete beginner to expert.",
    crossHubCta: "Browse the guides",
    paginationAriaLabel: "Blog pages",
    prevPage: "Previous",
    nextPage: "Next",
    pageLabel: "Page",
    showingLabel: "Showing",
    ofLabel: "of",
    readArticleCta: "Read Full Analysis",
    noArticlesMatch: "No published research articles matched your current filter.",
  },
  adminAutoDrip: {
    scheduleHeading: "Auto-Drip Publication Cadence",
    publishNowBtn: "Publish Now",
    autoDripBtn: "Auto-Drip Schedule",
    statusAll: "All",
    statusLive: "Live",
    statusScheduled: "Scheduled",
    statusDraft: "Draft",
    filterAriaLabel: "Filter blog articles by publication status",
    searchArticlesPlaceholder: "Filter queue by title, slug, or category...",
    nextReleaseLabel: "Next Scheduled Release (UTC)",
    noFilteredArticles: "No blog articles match the active status or search filter.",
  },
  affiliates: {
    referralCodeOptionalLabel: "Partner Referral Code (Optional)",
    adminTabLabel: "Affiliates & Payouts",
    dashboardTab: "Affiliates ({{affiliate_share}})",
    panelHeading: "Referral Links & Multi-Chain Revenue Share",
    panelSubheading:
      "Earn a recurring {{affiliate_share}} share of Payvify's protocol routing fee on every settled invoice across EVM Layer-2s, Solana, and Bitcoin—paid directly to your wallet starting at {{affiliate_min_payout,dp2}}.",
    programTermsLink: "Partner Program Overview",
    landingLinkLabel: "Primary Homepage Referral Link",
    directSignupLinkLabel: "Direct Merchant Registration Link",
    copyLinkBtn: "Copy",
    statClicks: "Total Clicks",
    statMerchants: "Referred Merchants",
    statShareRate: "Active Share Rate",
    statUnpaid: "Unpaid Balance",
    statLifetime: "Lifetime Earned",
    thresholdLabel: "Progress Toward Minimum Payout Threshold",
    thresholdReadyBadge: "Eligible for Batch Payout",
    payoutSettingsTitle: "Preferred Non-Custodial Affiliate Payout Wallet",
    payoutSettingsDesc:
      "Configure your preferred network and self-custody wallet to receive USDC or USDT once your unified balance reaches {{affiliate_min_payout,dp2}}.",
    payoutNetworkLabel: "Payout Network",
    payoutAssetLabel: "Stablecoin Asset",
    payoutAddressLabel: "Destination Wallet Address",
    savePayoutBtn: "Save Affiliate Payout Wallet",
    savedSuccess: "Affiliate payout destination verified and saved.",
    commissionLedgerHeading: "Recent Commission Ledger",
    payoutHistoryHeading: "Completed Payout Receipts",
    emptyCommissions: "No referral commissions accrued yet. Share your link to start earning.",
    emptyPayouts: "No completed affiliate payouts recorded yet.",
    heroBadge: "Non-Custodial Partner Program · {{affiliate_share}} Recurring Protocol Fee Share",
    heroTitle: "Payvify Affiliate Program: Earn {{affiliate_share}} Recurring Revenue Share in USDC & USDT",
    heroSubtitle:
      "Refer SaaS founders, WooCommerce stores, agencies, and freelancers to Payvify. Earn {{affiliate_share}} of protocol fees across EVM Layer-2s, Solana, and Bitcoin with a unified {{affiliate_min_payout,dp2}} payout threshold and zero custody lockups.",
    heroCtaPrimary: "Get Your Partner Referral Link",
    heroCtaSecondary: "Open Referral Dashboard",
    calcHeading: "Interactive Partner Earnings Estimator",
    calcSubheading:
      "Adjust referred active merchants and average monthly processing volume to project your recurring USDC & USDT payouts.",
    calcMerchantsLabel: "Referred Active Merchants",
    calcVolumeLabel: "Avg Monthly Volume per Merchant",
    calcGrossVolumeLabel: "Total Referred Monthly Volume",
    calcMonthlyShareLabel: "Projected Monthly Partner Payout",
    calcAnnualShareLabel: "Projected Annual Recurring Earnings",
  },
  footer: {
    tagline:
      "Non-custodial stablecoin payment gateway and atomic smart contract router engineered for sovereign internet commerce.",
    productHeading: "Platform & Tools",
    solutionsHeading: "Solutions",
    networksAssetsHeading: "Networks & Assets",
    trustHeading: "Trust, Legal & Governance",
    developersHeading: "Resources & Comparisons",
    merchantOnboarding: "Merchant Onboarding",
    merchantDashboard: "Merchant Dashboard",
    wooPlugin: "WooCommerce Plugin",
    affiliatesLink: "Affiliate Program ({{affiliate_share}})",
    researchBlog: "Engineering Research Blog",
    guidesLink: "Operational Playbooks (/guides)",
    glossaryLink: "Crypto Payments Glossary",
    noKycComplianceLink: "No-KYC & AML Architecture",
    contactLink: "Contact & Support",
    securityArch: "Security Architecture",
    networkStatus: "Live Network Status",
    aboutPlatform: "About Payvify",
    editorialPolicy: "YMYL Editorial Policy",
    termsLink: "Terms & Conditions",
    privacyLink: "GDPR Privacy Policy",
    cookiesLink: "Cookie Policy",
    cookieSettingsBtn: "Cookie Settings",
    apiReference: "REST API Reference v1",
    integrationsLink: "Integrations and plugins",
    nonCustodialDisclaimer:
      "Payvify is a non-custodial software orchestration and blockchain indexing interface. Payvify never holds, controls, or transmits customer or merchant funds.",
    rightsReserved: "Payvify. All rights reserved.",
  },
};
