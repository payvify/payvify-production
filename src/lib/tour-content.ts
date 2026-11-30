/**
 * The guided tour's pages and sections (components/GuidedTour.tsx).
 *
 * A page is a place in the app: a path, the tab it opens on, and the event
 * detail that switches the client to it when the path is already open. A
 * section points at an element by CSS selector; a section that is not on the
 * screen (an empty state, a panel the account does not have) is skipped.
 *
 * A value set in the super admin (the fee, the white-label surcharge and the
 * volume after which it is free) is written as a settings token
 * ({{fee_percent}}, see settings-text.ts), never as a number: GuidedTour
 * replaces the tokens with the current values (useSettingsText), and at the
 * built-in values the text reads exactly as before.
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
          target: '[data-tour="dash-nav"]',
          title: "Every part of your account",
          body: "Home, Payments, Payment links, Reports, Integrations, Developers, Webhooks and Security. The tour visits each one; you can also start it again from any of these pages.",
        },
        {
          target: '[data-tour="dash-header"]',
          title: "Your account and work modes",
          body: "Freelancer mode is for payment links, invoices and your public payment page. Developer mode is for stores, API keys and webhooks. Switch at any time: both work on the same account and the same wallets.",
        },
        {
          target: '[data-tour="dash-overview"]',
          title: "Your money at a glance",
          body: "Gross volume, what you actually received after every Payvify fee, the number of payments, the average payment, how many invoices get paid and what is still open. Each figure is compared with the period before.",
        },
        {
          target: '[data-tour="dash-period"]',
          title: "Choose the period",
          body: "Switch between 7, 30 and 90 days. The figures, the chart and the comparison follow the period you pick.",
        },
        {
          target: '[data-tour="dash-recent-activity"]',
          title: "Recent activity",
          body: "The latest invoices created, paid or expired. Open one to see its full timeline, the transaction and every webhook sent for it.",
        },
        {
          target: '[data-tour="fee-balance"]',
          title: "Fee balance",
          body: "Payments that cannot carry the {{fee_percent}} fee on-chain (Bitcoin, Litecoin, Dogecoin, TRON, native coins) add it here. Pay the balance from this card before it reaches your limit, which the card shows, or those payment methods pause until you do.",
        },
        {
          target: '[data-tour="revenue"]',
          title: "Payments over the period",
          body: "What your customers paid each day over the period chosen above (30 days unless you pick 7 or 90), in US dollars, and which coins and networks they used. Hover a bar to see the day's total and number of payments.",
        },
        {
          target: '[data-tour="payment-methods"]',
          title: "Payment methods",
          body: "Every network and coin your customers can pay with, and what each needs. A method marked as needing an address starts working as soon as you add a payout address for that network. Money always goes straight to your own wallet.",
        },
        {
          target: '[data-tour="whitelabel"]',
          title: "White-label checkout",
          body: "Put your own brand name, logo, colour and support email on your payment pages. It adds {{wl_surcharge}} per paid invoice until {{wl_free_threshold}} of payments are settled, and is free after that.",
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
          body: "Enter an amount and choose a network and coin, or leave the choice to your customer with universal checkout. You get an invoice link and a QR code to send; the invoice confirms itself once the payment is on-chain. For a link that never expires, use Payment links.",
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
      key: "payments",
      name: "Payments",
      path: "/dashboard/payments",
      sections: [
        {
          target: '[data-tour="payments-filters"]',
          title: "Find any payment",
          body: "Search by order id, invoice id, transaction hash or payer wallet, and filter by status, store, network, coin and dates. Totals for what you filtered are shown above the list.",
        },
        {
          target: '[data-tour="payments-table"]',
          title: "Every invoice, with its status",
          body: "Pending, confirming, paid or expired, with the amount in dollars and in the coin. Click a row to open the payment: amounts and fees, the timeline, the transaction and the webhooks sent for it.",
        },
        {
          target: '[data-tour="payments-export"]',
          title: "Export what you see",
          body: "Download the filtered list as CSV for your accounting, with the fee and the net amount of every paid invoice.",
        },
      ],
    },
    {
      key: "links",
      name: "Payment links",
      path: "/dashboard/links",
      sections: [
        {
          target: '[data-tour="links-builder"]',
          title: "Create a payment link",
          body: "Set an amount in USD or EUR, say what it is for and choose the coins. Lock the amount, or let the customer change it. A payment link never expires.",
        },
        {
          target: '[data-tour="links-profile"]',
          title: "Your public payment page",
          body: "payvify.io/@yourname takes any amount at any time. Share the link or its QR code in your bio, emails and invoices.",
        },
        {
          target: '[data-tour="links-invoice"]',
          title: "One-off invoice links",
          body: "An invoice for one exact amount, for one customer. It expires after the platform's payment window, so send it when the customer is ready to pay.",
        },
      ],
    },
    {
      key: "reports",
      name: "Reports",
      path: "/dashboard/reports",
      sections: [
        {
          target: '[data-tour="reports-filters"]',
          title: "Monthly statements",
          body: "Pick a month and a store, or all stores, to see what was paid, the fees taken on-chain or added to the fee balance, and what you received.",
        },
        {
          target: '[data-tour="reports-actions"]',
          title: "CSV and PDF",
          body: "Download the statement as CSV, or print it and save it as PDF for your accountant.",
        },
        {
          target: '[data-tour="reports-summary"]',
          title: "The last 12 months",
          body: "One line per month: volume, fees, net and number of payments, so you can see the trend at a glance.",
        },
      ],
    },
    {
      key: "integrations",
      name: "Integrations",
      path: "/dashboard/integrations",
      sections: [
        {
          target: '[data-tour="integrations-plugins"]',
          title: "Plugins for your shop",
          body: "WooCommerce, Easy Digital Downloads, PrestaShop, OpenCart, Magento 2 and WHMCS, each with its version, size and checksum. Download, install, paste your API key and webhook secret, and your orders are marked paid on their own.",
        },
        {
          target: '[data-tour="integrations-stores"]',
          title: "What each store needs",
          body: "Where to find the API key and webhook secret of each store, and the webhook address for your own code.",
        },
        {
          target: '[data-tour="integrations-guides"]',
          title: "Step-by-step guides",
          body: "Guides for every way to accept Payvify: shop plugins, Shopify, Wix, Squarespace, Webflow, WordPress, plain HTML, and code for Node.js, Next.js, PHP, Laravel, Python, Ruby and Go.",
        },
      ],
    },
    {
      key: "developers-page",
      name: "Developers",
      path: "/dashboard/developers",
      sections: [
        {
          target: '[data-tour="dev-page-keys"]',
          title: "API key and webhook secret",
          body: "Reveal or rotate each store's credentials. With 2FA on, both need a one-time code, and every reveal is recorded in your security log.",
        },
        {
          target: '[data-tour="dev-page-test-webhook"]',
          title: "Send a test webhook",
          body: "Sends a signed sample payment to your webhook address and shows the answer your server gave, without creating an invoice.",
        },
        {
          target: '[data-tour="dev-page-quickstart"]',
          title: "Quickstart",
          body: "Copy-ready examples in curl, Node.js and PHP for creating an invoice and checking a webhook signature.",
        },
      ],
    },
    {
      key: "webhooks-page",
      name: "Webhook log",
      path: "/dashboard/webhooks",
      sections: [
        {
          target: '[data-tour="webhooks-success-rate"]',
          title: "Delivery success",
          body: "How many webhooks your server accepted over the last 7 and 30 days. Anything other than a 2xx answer counts as a failure and is retried.",
        },
        {
          target: '[data-tour="webhooks-table"]',
          title: "Every delivery and the next retry",
          body: "Each attempt with its HTTP status and your server's answer, attempt n of 5, and when the next automatic retry happens. Resend one after fixing your endpoint.",
        },
      ],
    },
    {
      key: "security-page",
      name: "Security",
      path: "/dashboard/security",
      sections: [
        {
          target: '[data-tour="security-password"]',
          title: "Password",
          body: "Change your password. With 2FA on you also confirm it with a one-time code.",
        },
        {
          target: '[data-tour="security-2fa"]',
          title: "Two-factor authentication",
          body: "Codes sent to your Telegram protect sign-in, payout wallet changes and API keys. Turning 2FA off also needs a code.",
        },
        {
          target: '[data-tour="security-logins"]',
          title: "Sign-in history",
          body: "Every sign-in and failed attempt with time, IP address, browser and system. If you see anything you do not recognise, change your password at once.",
        },
        {
          target: '[data-tour="security-activity"]',
          title: "Account activity",
          body: "Payout wallet changes, key reveals and rotations, 2FA and Telegram changes, and actions taken by Payvify support on your account.",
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
          body: "Stores and API keys, webhook deliveries, a live invoice creator (real, payable invoices) with your full ledger, and security settings. The tour visits each of them.",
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
      name: "Live invoices and ledger",
      path: "/dashboard",
      tab: "developer",
      activate: { tab: "developer", devTab: "invoices" },
      sections: [
        {
          target: '[data-tour="dev-invoices"]',
          title: "Create invoices like your server would",
          body: "Make an invoice with any network, coin, order id and callback, exactly as the API does, and follow it through the checkout. These invoices are real and can be paid. Below it is the ledger of every invoice of the store.",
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
          body: "Volume, fees earned, stores and invoices at a glance, with every account below. Click a username for the full merchant profile; verify or suspend an account from its row (it asks for your PIN or a 2FA code).",
        },
      ],
    },
    {
      key: "merchants",
      name: "Merchant directory",
      path: "/admin/merchants",
      sections: [
        {
          target: '[data-tour="admin-merchant-directory-filters"]',
          title: "Find any merchant",
          body: "Search by username, store, id or any payout address, and filter by status, 2FA, white-label, fee balance at the account's limit or accounts with a custom limit.",
        },
        {
          target: '[data-tour="admin-merchant-directory"]',
          title: "Open the full profile",
          body: "Click a username for everything about the account: volume and fees, stores and payout wallets, invoices, fee ledger and its own fee balance limit, webhooks, sign-ins, affiliates, notes and the admin history, with every action audited.",
        },
      ],
    },
    {
      key: "networks",
      name: "Networks and coins",
      path: "/admin",
      tab: "networks",
      activate: { tab: "networks" },
      sections: [
        {
          target: '[data-tour="networks-coverage"]',
          title: "All 22 coins at a glance",
          body: "Every network and coin pair: whether it is on, its USD limits, how the fee is taken and whether its fee wallet is set.",
        },
        {
          target: '[data-tour="networks-cards"]',
          title: "Control each network and each coin",
          body: "Turn a network or a single coin on or off, set a minimum and maximum per coin, and change confirmations (with your PIN or a 2FA code). The fee wallet, router and endpoints of each network are shown here too.",
        },
      ],
    },
    {
      key: "system",
      name: "System check",
      path: "/admin",
      tab: "system",
      activate: { tab: "system" },
      sections: [
        {
          target: adminTab("system"),
          title: "Live health of everything",
          body: "Database, every network and endpoint, fee wallets and routers, prices, gas wallets, background jobs, webhooks, invoices, notifications and security, each with a fix when something needs attention. Read-only: running it changes nothing.",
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
          body: "The fee wallet of every network (Base, Polygon, Arbitrum, BNB Chain, Solana, Bitcoin, Litecoin, Dogecoin and TRON), the router contracts that split payments, the gas wallets, and every merchant's fee balance and limit, with adjustments. Changes here need your master PIN or a 2FA code.",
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
          title: "Checkout switches and fees",
          body: "Pause all checkouts, turn single networks on or off, set the platform fee, the white-label surcharge and the volume after which it is free, invoice limits and expiry, and the fee balance limit at which direct rails pause (the platform default; a merchant's profile can set its own). Public pages, the docs and the guides show that default and update on their own. Confirmations and single coins are set in Networks & Coins.",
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
          body: "Email, price-feed, TronGrid and screening keys, stored encrypted; the Telegram bot and webhook; and which operator alerts you receive.",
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
