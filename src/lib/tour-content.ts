/**
 * The guided tour's pages and sections (components/GuidedTour.tsx).
 *
 * A page is a place in the app: a path, the tab it opens on, and the event
 * detail that switches the client to it when the path is already open. A
 * section points at an element by CSS selector; a section that is not on the
 * screen (an empty state, a panel the account does not have) is skipped.
 */

export type TourArea = "dashboard" | "admin";

export interface TourSection {
  target: string;
  title: string;
  body: string;
}

export interface TourPage {
  key: string;
  name: string;
  path: string;
  /** The ?tab= the page opens on. */
  tab?: string;
  /** Sent with the activation event, for tabs switched on the client. */
  activate?: Record<string, string>;
  sections: TourSection[];
}

const adminTab = (tab: string) => `[aria-labelledby="admin-tab-${tab}"]`;

export const TOUR_PAGES: Record<TourArea, TourPage[]> = {
  dashboard: [
    {
      key: "overview",
      name: "Account overview",
      path: "/dashboard",
      tab: "freelancer",
      activate: { tab: "freelancer" },
      sections: [
        {
          target: '[data-tour="dash-header"]',
          title: "Your account and work modes",
          body: "Freelancer mode is for payment links, invoices and your public payment page. Developer mode is for stores, API keys and webhooks. Switch at any time: both work on the same account and the same wallets.",
        },
        {
          target: '[data-tour="fee-balance"]',
          title: "Fee balance",
          body: "Payments that cannot carry the 0.5% fee on-chain (Bitcoin, Litecoin, Dogecoin, TRON, native coins) add it here. Pay the balance from this card before it reaches $5, or those payment methods pause until you do.",
        },
        {
          target: '[data-tour="revenue"]',
          title: "Payments in the last 30 days",
          body: "What your customers paid each day over the last 30 days, in US dollars, and which coins and networks they used. Hover a bar to see the day's total and number of payments.",
        },
        {
          target: '[data-tour="payment-methods"]',
          title: "Payment methods",
          body: "Every network and coin your customers can pay with, and what each needs. A method marked as needing an address starts working as soon as you add a payout address for that network. Money always goes straight to your own wallet.",
        },
        {
          target: '[data-tour="whitelabel"]',
          title: "White-label checkout",
          body: "Put your own brand name, logo, colour and support email on your payment pages. It adds 0.5% per paid invoice until $20,000 of payments are settled, and is free after that.",
        },
      ],
    },
    {
      key: "invoices",
      name: "Invoices and payment links",
      path: "/dashboard",
      tab: "freelancer",
      activate: { tab: "freelancer" },
      sections: [
        {
          target: '[data-tour="fl-quick-invoice"]',
          title: "Create an invoice in seconds",
          body: "Enter an amount and choose a network and coin, or leave the choice to your customer with universal checkout. You get a payment link and a QR code to send; the invoice confirms itself once the payment is on-chain.",
        },
        {
          target: "#payout-wallet-editor",
          title: "Payout wallets",
          body: "The addresses your customers pay into: one EVM address for Base, Polygon, Arbitrum and BNB Chain, plus Solana, Bitcoin, Litecoin, Dogecoin and TRON. With 2FA on, changing one needs a code, and you are alerted every time.",
        },
        {
          target: '[data-tour="fl-public-profile"]',
          title: "Your public payment page",
          body: "A permanent page at payvify.io/@yourname where anyone can pay you any amount. Share it in your email signature, invoices or social profiles.",
        },
        {
          target: '[data-tour="fl-ledger"]',
          title: "Income ledger and CSV export",
          body: "Every invoice with its status, the fee and what you received. Export everything to CSV for your accounting.",
        },
      ],
    },
    {
      key: "developer",
      name: "Stores and API keys",
      path: "/dashboard",
      tab: "developer",
      activate: { tab: "developer", devTab: "stores" },
      sections: [
        {
          target: '[data-tour="dev-tabs"]',
          title: "Developer sections",
          body: "Stores and API keys, webhook deliveries, a test invoice creator with your full ledger, and security settings. The tour visits each of them.",
        },
        {
          target: '[data-tour="dev-stores"]',
          title: "Stores",
          body: "Each website or app you sell through is a store with its own API key, webhook and payout wallets. Create one per site so their payments and keys stay separate.",
        },
        {
          target: '[data-tour="dev-api-keys"]',
          title: "API key and webhook secret",
          body: "Your server creates invoices with the API key (X-Payvify-Key) and checks each webhook with the HMAC-SHA256 secret. Keep both on your server only; rotate them here if one is ever exposed.",
        },
        {
          target: "#payout-wallets",
          title: "Webhook endpoint and per-network wallets",
          body: "Where payment notifications are sent, and a separate payout address per network if you want one. A paid invoice is reported to your webhook once, signed, with retries if your server is down.",
        },
      ],
    },
    {
      key: "webhooks",
      name: "Webhook deliveries",
      path: "/dashboard",
      tab: "developer",
      activate: { tab: "developer", devTab: "webhooks" },
      sections: [
        {
          target: '[data-tour="dev-webhooks"]',
          title: "Every delivery, inspectable",
          body: "Each webhook Payvify sent to your server, with the answer it got. Open one to see the exact signed JSON, and resend it after fixing your endpoint.",
        },
      ],
    },
    {
      key: "dev-invoices",
      name: "Test invoices and ledger",
      path: "/dashboard",
      tab: "developer",
      activate: { tab: "developer", devTab: "invoices" },
      sections: [
        {
          target: '[data-tour="dev-invoices"]',
          title: "Create invoices like your server would",
          body: "Make an invoice with any network, coin, order id and callback, exactly as the API does, and follow it through the checkout. Below it is the ledger of every invoice of the store.",
        },
      ],
    },
    {
      key: "security",
      name: "Security and notifications",
      path: "/dashboard",
      tab: "developer",
      activate: { tab: "developer", devTab: "security" },
      sections: [
        {
          target: '[data-tour="telegram-notifications"]',
          title: "Telegram notifications",
          body: "Connect Telegram in one click to be told about new invoices, payments, expiries and security events, and to receive your 2FA codes.",
        },
        {
          target: '[data-tour="dev-security"]',
          title: "Two-factor authentication and wallet locks",
          body: "With 2FA on, signing in and changing a payout address need a fresh code. It is the one setting that stops a stolen password from redirecting your payments.",
        },
      ],
    },
    {
      key: "affiliates",
      name: "Affiliate program",
      path: "/dashboard",
      tab: "affiliates",
      activate: { tab: "affiliates" },
      sections: [
        {
          target: '[data-tour="aff-links"]',
          title: "Your referral link",
          body: "Share it: you earn a share of the platform fee on every payment the stores you refer receive, for as long as they use Payvify.",
        },
        {
          target: '[data-tour="aff-payout"]',
          title: "Where commissions are paid",
          body: "The network, coin and address your commissions are sent to once they pass the minimum payout.",
        },
        {
          target: '[data-tour="aff-ledger"]',
          title: "Commissions and payouts",
          body: "Every commission earned and every payout made, with its transaction.",
        },
      ],
    },
  ],
  admin: [
    {
      key: "overview",
      name: "Overview",
      path: "/admin",
      tab: "overview",
      activate: { tab: "overview" },
      sections: [
        {
          target: '[data-tour="admin-header"]',
          title: "Master Control Center",
          body: "Click the title at any time for a live summary of the platform (checkout, networks, alerts, open invoices) and to come back to this overview. The links beside it open visitor analytics, the blog and the public status page.",
        },
        {
          target: adminTab("overview"),
          title: "Platform overview",
          body: "Volume, fees earned, stores and invoices at a glance, with every account and its stores below. Suspend or reinstate an account from its row.",
        },
      ],
    },
    {
      key: "wallets",
      name: "Wallets and contracts",
      path: "/admin",
      tab: "wallets",
      activate: { tab: "wallets" },
      sections: [
        {
          target: adminTab("wallets"),
          title: "Treasury wallets, routers and fee balances",
          body: "Where the platform fee is paid on each network, the router contracts that split payments, the gas wallets, and every merchant's fee balance with adjustments. Changes here need your master PIN or a 2FA code.",
        },
      ],
    },
    {
      key: "operations",
      name: "Kill-switches and fees",
      path: "/admin",
      tab: "operations",
      activate: { tab: "operations" },
      sections: [
        {
          target: adminTab("operations"),
          title: "Checkout switches, fee and confirmations",
          body: "Pause all checkouts, turn single networks on or off, set the platform fee, the white-label surcharge and the volume after which it is free, invoice limits and expiry, and how many confirmations each network needs before a payment counts.",
        },
      ],
    },
    {
      key: "rpc",
      name: "Multi-RPC pool",
      path: "/admin",
      tab: "rpc",
      activate: { tab: "rpc" },
      sections: [
        {
          target: adminTab("rpc"),
          title: "Network endpoints with failover",
          body: "The endpoints payments are verified through, per network, with their health. If one fails, the next takes over automatically; add your own provider for more headroom.",
        },
      ],
    },
    {
      key: "integrations",
      name: "API vault and Telegram",
      path: "/admin",
      tab: "integrations",
      activate: { tab: "integrations" },
      sections: [
        {
          target: adminTab("integrations"),
          title: "Encrypted API keys and the Telegram hub",
          body: "Email, price-feed and screening keys, stored encrypted; the Telegram bot and webhook; and which operator alerts you receive.",
        },
      ],
    },
    {
      key: "security",
      name: "Security and 2FA",
      path: "/admin",
      tab: "security",
      activate: { tab: "security" },
      sections: [
        {
          target: adminTab("security"),
          title: "Your own sign-in protection",
          body: "Authenticator and Telegram codes for this admin account, and recovery codes. Keep at least one factor active: money actions ask for it.",
        },
      ],
    },
    {
      key: "aml",
      name: "AML screening",
      path: "/admin",
      tab: "aml",
      activate: { tab: "aml" },
      sections: [
        {
          target: adminTab("aml"),
          title: "Sanctions and exploit screening",
          body: "Addresses checked on every payment and payout setting: the OFAC list and your own blocklist, in strict or flag-only mode, with every hit logged.",
        },
      ],
    },
    {
      key: "affiliates",
      name: "Affiliates",
      path: "/admin",
      tab: "affiliates",
      activate: { tab: "affiliates" },
      sections: [
        {
          target: adminTab("affiliates"),
          title: "Program settings and payouts",
          body: "The commission share and minimum payout, the accounts that are owed, a CSV for paying them, and recording each payout with its transaction (each commission is paid once).",
        },
      ],
    },
    {
      key: "inbox",
      name: "Inbox",
      path: "/admin",
      tab: "inbox",
      activate: { tab: "inbox" },
      sections: [
        {
          target: adminTab("inbox"),
          title: "Contact form messages",
          body: "Messages sent through the contact page; reply from here and the answer is emailed.",
        },
      ],
    },
    {
      key: "ads",
      name: "Ad slots",
      path: "/admin",
      tab: "ads",
      activate: { tab: "ads" },
      sections: [
        {
          target: adminTab("ads"),
          title: "Consent-aware ad slots",
          body: "The banner placements across the site, each switched on or off, with impressions. Slots that need consent only show once a visitor accepts.",
        },
      ],
    },
    {
      key: "blog",
      name: "Blog and guides",
      path: "/admin",
      tab: "blog",
      activate: { tab: "blog" },
      sections: [
        {
          target: adminTab("blog"),
          title: "Articles and guides",
          body: "Write, schedule and publish articles and guides; scheduled ones go live on their date without anyone pressing a button.",
        },
      ],
    },
    {
      key: "audit",
      name: "Audit trail",
      path: "/admin",
      tab: "audit",
      activate: { tab: "audit" },
      sections: [
        {
          target: adminTab("audit"),
          title: "Every admin action, recorded",
          body: "Who changed what and when, failed webhook deliveries to retry, and the security log. Filter by action to investigate.",
        },
      ],
    },
    {
      key: "analytics",
      name: "Visitor analytics",
      path: "/admin/analytics",
      sections: [
        {
          target: "main",
          title: "Visits without cookies",
          body: "Page views and unique visitors per day, top pages, referrers, countries, devices and campaigns. No cookies and no IP addresses are stored.",
        },
      ],
    },
  ],
};
