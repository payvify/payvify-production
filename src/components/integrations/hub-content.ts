import type { IntegrationLink, IntegrationMethod, IntegrationPageEntry } from "@/lib/integrations/types";
import { formatDuration, type IntegrationGroupId } from "@/lib/integrations";
import { coinsByNetwork } from "./coins";

function listInEnglish(items: readonly string[], last = "and"): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} ${last} ${items[items.length - 1]}`;
}

function halfHours(minutes: number): string {
  const h = Math.round((minutes / 60) * 2) / 2;
  return String(h);
}

/** "15 to 30 minutes", "About 2 hours", "30 minutes to about 2 hours". */
export function formatTimeRange(minutes: readonly number[]): string {
  const valid = minutes.filter((m) => Number.isFinite(m) && m > 0);
  if (valid.length === 0) return "Varies";
  const lo = Math.min(...valid);
  const hi = Math.max(...valid);
  if (lo === hi) {
    const one = formatDuration(lo);
    return one.charAt(0).toUpperCase() + one.slice(1);
  }
  if (hi < 60) return `${lo} to ${hi} minutes`;
  if (lo >= 60) return `About ${halfHours(lo)} to ${halfHours(hi)} hours`;
  return `${lo} minutes to ${formatDuration(hi)}`;
}

const PLUGIN_METHODS: readonly IntegrationMethod[] = ["plugin", "module", "extension", "gateway-module"];

export interface CompareRow {
  way: string;
  setupTime: string;
  coding: string;
  ordersUpdate: string;
  automatic: boolean;
  bestFor: string;
}

/** The comparison table of the hub, from the registry (rows without entries are left out). */
export function compareRows(entries: readonly IntegrationPageEntry[]): CompareRow[] {
  const plugins = entries.filter((e) => PLUGIN_METHODS.includes(e.method));
  const links = entries.filter((e) => e.method === "payment-link");
  const apis = entries.filter((e) => e.method === "api" || e.method === "sdk");
  const builders = links.filter((e) => e.category === "website-builder").map((e) => e.name);
  const rows: CompareRow[] = [];
  if (plugins.length) {
    rows.push({
      way: "Store plugin",
      setupTime: formatTimeRange(plugins.map((e) => e.timeMinutes)),
      coding: "None",
      ordersUpdate: "Yes",
      automatic: true,
      bestFor: `Shops on ${listInEnglish(plugins.map((e) => e.name))}`,
    });
  }
  if (links.length) {
    rows.push({
      way: "Payment link or button",
      setupTime: formatTimeRange(links.map((e) => e.timeMinutes)),
      coding: "None: copy and paste",
      ordersUpdate: "No: you match each payment by its note",
      automatic: false,
      bestFor: `${builders.length ? `Sites on ${listInEnglish(builders, "or")}, ` : ""}plain HTML pages, and selling without a website`,
    });
  }
  if (apis.length) {
    rows.push({
      way: "API",
      setupTime: formatTimeRange(apis.map((e) => e.timeMinutes)),
      coding: "Yes: server code",
      ordersUpdate: "Yes, from a signed webhook",
      automatic: true,
      bestFor: `Custom shops, SaaS and apps in ${listInEnglish(apis.map((e) => e.name), "or")}`,
    });
  }
  return rows;
}

/**
 * "22 combinations: USDC, USDT, ... on Base, Polygon, ...", from the platform's
 * rails. The pairs in `pausedRails` (switched off in the super admin, see
 * src/lib/integrations/rail-status.ts) are left out of the count and the lists.
 */
export function coinsAnswer(pausedRails: readonly string[] = []): string {
  const paused = new Set(pausedRails);
  const groups = coinsByNetwork()
    .map((g) => ({ ...g, coins: g.coins.filter((c) => !paused.has(c.key)) }))
    .filter((g) => g.coins.length > 0);
  const onCount = groups.reduce((n, g) => n + g.coins.length, 0);
  if (onCount === 0) {
    return "None at the moment: Payvify has paused every network and coin. Payments resume when they are switched back on.";
  }
  const coins: string[] = [];
  for (const g of groups) for (const c of g.coins) if (!coins.includes(c.currency)) coins.push(c.currency);
  return `${onCount} combinations: ${listInEnglish(coins)} on ${listInEnglish(groups.map((g) => g.name))}. Customers see the ones your store has payout addresses for.`;
}

/**
 * The words of the /integrations hub. Pure data, so the tests can check the
 * links and the wording the same way they check the integration entries.
 */

export const HUB_META = {
  title: "Crypto Payment Plugins and Integrations",
  description:
    "Free plugins for WooCommerce, PrestaShop, OpenCart, Magento and WHMCS, payment buttons for Shopify, Wix and Squarespace, and API code for developers.",
};

export const HUB_INTRO =
  "There are three ways to accept crypto with Payvify. Pick the one that fits how you sell; you can use several with the same account. Whichever you choose, the customer pays from their own wallet straight into yours.";

export interface HubWay {
  id: "plugin" | "link" | "api";
  title: string;
  text: string;
  /** The hub section it points to. */
  group: IntegrationGroupId;
}

export const HUB_WAYS: readonly HubWay[] = [
  {
    id: "plugin",
    title: "Store plugin",
    text: "Install a free plugin in WooCommerce, Easy Digital Downloads, PrestaShop, OpenCart, Magento or WHMCS. Customers choose Pay with crypto at checkout and the order is marked paid on its own.",
    group: "ecommerce",
  },
  {
    id: "link",
    title: "Payment link or button",
    text: "Create a link in your dashboard and share it, or paste its button on Shopify, Wix, Squarespace, Webflow, WordPress or any HTML page. No code: you match each payment to the sale by its note.",
    group: "builders",
  },
  {
    id: "api",
    title: "API",
    text: "Your developer creates invoices from your server and receives signed webhooks. Complete samples for Node.js, Next.js, PHP, Laravel, Python, Ruby on Rails and Go.",
    group: "developers",
  },
];

export interface HubDecision {
  situation: string;
  advice: string;
  links: IntegrationLink[];
}

export const HUB_DECISIONS: readonly HubDecision[] = [
  {
    situation: "You sell with WooCommerce, Easy Digital Downloads, PrestaShop, OpenCart or Magento",
    advice: "Install the free plugin for your shop. Customers choose Pay with crypto at checkout and orders are marked paid automatically.",
    links: [
      { label: "WooCommerce", href: "/docs/woocommerce" },
      { label: "Easy Digital Downloads", href: "/integrations/easy-digital-downloads" },
      { label: "PrestaShop", href: "/integrations/prestashop" },
      { label: "OpenCart", href: "/integrations/opencart" },
      { label: "Magento", href: "/integrations/magento" },
    ],
  },
  {
    situation: "You bill hosting or software clients with WHMCS",
    advice: "Install the WHMCS gateway module: clients pay their invoices in crypto and the payment is applied to the invoice.",
    links: [{ label: "WHMCS", href: "/integrations/whmcs" }],
  },
  {
    situation: "You sell on Shopify",
    advice: "Add a manual payment method called Crypto (Payvify) and send a payment link for each crypto order. Shopify does not let Payvify update orders, so you mark them paid.",
    links: [{ label: "Shopify", href: "/integrations/shopify" }],
  },
  {
    situation: "Your site runs on Wix, Squarespace, Webflow or WordPress, or is plain HTML",
    advice: "Paste a payment button from your dashboard. It takes about ten minutes and needs no plugin or code.",
    links: [
      { label: "Wix", href: "/integrations/wix" },
      { label: "Squarespace", href: "/integrations/squarespace" },
      { label: "Webflow", href: "/integrations/webflow" },
      { label: "WordPress", href: "/integrations/wordpress" },
      { label: "HTML website", href: "/integrations/html-website" },
    ],
  },
  {
    situation: "You have no website",
    advice: "Share payment links and QR codes by email, chat or social media, or send people to your public profile for any amount.",
    links: [{ label: "Payment links", href: "/integrations/payment-links" }],
  },
  {
    situation: "You or your developer build the checkout",
    advice: "Use the API: create an invoice per order, redirect to the payment page, verify the signed webhook and poll as a fallback.",
    links: [
      { label: "Node.js", href: "/integrations/nodejs" },
      { label: "Next.js", href: "/integrations/nextjs" },
      { label: "PHP", href: "/integrations/php" },
      { label: "Laravel", href: "/integrations/laravel" },
      { label: "Python", href: "/integrations/python" },
      { label: "Ruby on Rails", href: "/integrations/ruby-on-rails" },
      { label: "Go (Golang)", href: "/integrations/go" },
      { label: "API reference", href: "/docs" },
    ],
  },
];

/**
 * The hub FAQ. Answers may quote the super admin settings as tokens
 * ({{fee_percent}}): the hub page replaces them with the current values. The
 * coins answer leaves out the pairs in `pausedRails` (see coinsAnswer).
 */
export function buildHubFaqs(pausedRails: readonly string[] = []): ReadonlyArray<{ question: string; answer: string }> {
  return [
    {
      question: "Which integration should I start with?",
      answer:
        "If your shop runs on WooCommerce, Easy Digital Downloads, PrestaShop, OpenCart, Magento or WHMCS, use its plugin: orders update on their own. On any other site, start with a payment button; it takes minutes. Move to the API when you want a custom checkout that marks orders paid automatically.",
    },
    {
      question: "Do I need a developer?",
      answer:
        "Not for the plugins or for payment links and buttons: each guide is written for shop owners, with a check after every step. The API guides are for developers.",
    },
    {
      question: "Do orders update automatically?",
      answer:
        "With a plugin or the API, yes: Payvify sends a signed webhook and the order is marked paid after the signature and the amount are checked. With payment links and buttons, nothing changes on your site; you see each payment in your Payvify dashboard and match it by its note.",
    },
    {
      question: "Can I test before going live?",
      answer:
        "payvify.io has no test network. The honest test is a real $1 payment in USDC on Base or Solana from your own wallet; the money lands in your own payout wallet. Developers can also send a signed test webhook from Dashboard > Developers, to the webhook URL saved there, without paying.",
    },
    {
      question: "What does it cost?",
      answer:
        "The plugins and the account are free. Payvify charges {{fee_percent}} per payment and no monthly fee. On USDC and USDT on Base, Polygon, Arbitrum and BNB Smart Chain, and on every Solana coin, the fee is split off inside the payment; on Bitcoin, Litecoin, Dogecoin, TRON and the native coins ETH, POL and BNB you receive the full amount and the fee is added to your fee balance. EURC on Base is split inside the payment only when the Payvify router contract lists EURC; otherwise its fee goes on your fee balance too.",
    },
    {
      question: "Does Payvify hold my money?",
      answer:
        "No. Every payment goes from the customer's wallet straight to yours. Payvify creates the invoice, checks the payment on the blockchain and tells your store; it never holds, pools or moves your funds.",
    },
    {
      question: "Which coins can my customers use?",
      answer: coinsAnswer(pausedRails),
    },
    {
      question: "Can I use more than one integration?",
      answer:
        "Yes. One account can run a store plugin, payment links for invoices and an API integration at the same time. Each store in your account has its own API key and webhook secret.",
    },
  ];
}

/** The hub FAQ with every pair on, as written (tokens not replaced). */
export const HUB_FAQS: ReadonlyArray<{ question: string; answer: string }> = buildHubFaqs();
