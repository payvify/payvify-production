/**
 * The welcome email a merchant receives after registering: subject, plain text
 * and HTML, built from the account details alone. Pure: no network, no database.
 *
 * - It never contains a password or the Personal Access API Key.
 * - Its subject is fixed, and the only text the registrant chose is the username
 *   (letters, digits, "_", "." and "-"), so the form cannot be used to send a
 *   message of someone else's making from payvify.io.
 * - No images and no tracking: it reads the same with remote content blocked.
 * - The fee and the fee balance limit are the values set in the super admin
 *   when the email is built (welcome-email.ts reads them from the runtime
 *   settings), written the way the public pages write them.
 */

import { formatUsdForText } from "./settings-text";

export interface WelcomeEmailDetails {
  username: string;
  userId: string;
  storeId: string;
  email: string;
  /** ISO timestamp of the registration. */
  registeredAt: string;
  /** Platform fee per payment, in percent; 0 when none is charged. */
  feePercent: number;
  /** Fee balance in USD at which payment methods without an on-chain fee pause. */
  feeBalanceLimitUsd: number;
}

export interface WelcomeEmailContent {
  subject: string;
  text: string;
  html: string;
}

export const WELCOME_EMAIL_SUBJECT = "Welcome to Payvify: your merchant account is ready";

const DEFAULT_BASE_URL = "https://payvify.io";

/** Links always point at an https origin; anything else falls back to payvify.io. */
export function welcomeEmailBaseUrl(raw?: string | null): string {
  const value = (raw || "").trim();
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.origin;
  } catch {
    // not a URL
  }
  return DEFAULT_BASE_URL;
}

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatUtc(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function formatPercent(value: number): string {
  return `${(Math.round(value * 100) / 100).toFixed(2)}%`;
}

/** "$150", "$12.50", "$1,500": the same form as the limit on the public pages. */
function formatUsd(value: number): string {
  return formatUsdForText(value);
}

/** A line with a bold lead-in. `link` turns the matching words of the body into a link. */
interface Item {
  lead: string;
  body: string;
  link?: { text: string; href: string };
}

interface Content {
  intro: string;
  account: Array<[string, string]>;
  howItWorks: Item[];
  steps: Item[];
  safety: Item[];
  notYou: Item;
  links: { dashboard: string; guides: string; docs: string; home: string };
}

function buildContent(d: WelcomeEmailDetails, base: string): Content {
  const login = `${base}/login`;
  const contact = `${base}/contact`;
  const fee: Item =
    d.feePercent > 0
      ? {
          lead: `${formatPercent(d.feePercent)} per payment.`,
          body:
            "Where the network allows it (Base, Polygon, Arbitrum and BNB Chain through the router contract, and Solana), " +
            "the fee is split off inside the payment itself. Where it cannot be, for example on Bitcoin, you receive the " +
            `full amount and the fee is added to a balance; once that balance reaches ${formatUsd(d.feeBalanceLimitUsd)}, ` +
            "you settle it from your dashboard to keep using those payment methods.",
        }
      : { lead: "No platform fee", body: "is charged at the moment." };

  return {
    intro: "your merchant account is ready. Here are your account details and three steps to your first payment.",
    account: [
      ["Username", d.username],
      ["Merchant ID", d.userId],
      ["Default store ID", d.storeId],
      ["Email on file", d.email],
      ["Registered", formatUtc(d.registeredAt)],
    ],
    howItWorks: [
      {
        lead: "Non-custodial.",
        body: "Payments go from your customer's wallet straight to yours; Payvify never holds your funds.",
      },
      fee,
      { lead: "No KYC or KYB.", body: "You can start without sending identity documents." },
    ],
    steps: [
      {
        lead: "Configure your payout wallets.",
        body:
          "The address you registered with receives payments on Base, Polygon, Arbitrum and BNB Chain. " +
          "To accept Solana or Bitcoin as well, add those addresses to your store in the dashboard.",
      },
      {
        lead: "Link Telegram and your webhook.",
        body:
          "Link Telegram in the dashboard to get a message the moment a payment arrives. If your shop or app " +
          "should react to payments, add a webhook URL: every webhook carries an HMAC-SHA256 signature " +
          "(X-Payvify-Signature) so your server can check that it came from Payvify.",
      },
      {
        lead: "Issue your first invoice.",
        body: "Create an invoice or a payment link in the dashboard, or through the API with your store's API key.",
      },
    ],
    safety: [
      {
        lead: "We never ask for your password or your Personal Access API Key,",
        body: "by email or anywhere else. This email does not contain them, and no Payvify email ever will.",
      },
      {
        lead: "Your Personal Access API Key is needed every time you sign in.",
        body: "Keep it in a password manager, together with your password.",
      },
      {
        lead: "Sign in only at",
        body: `${login}, and check the address before you type your password.`,
        link: { text: login, href: login },
      },
    ],
    notYou: {
      lead: "Didn't create this account?",
      body:
        "Someone entered this email address when registering. You can ignore this message: the account has no " +
        "access to your money or your wallets. To have your address removed from it, reply to this email or " +
        `write to us at ${contact}.`,
      link: { text: contact, href: contact },
    },
    links: { dashboard: `${base}/dashboard`, guides: `${base}/guides`, docs: `${base}/docs`, home: base },
  };
}

const PREVIEW_NOTE = "Preview: this is the welcome email new merchants receive. The account details below are examples.";
const FOOTER_REASON = "You are receiving this email because this address was used to register a Payvify merchant account.";
const PREHEADER = "Your account details, three steps to your first payment, and how to keep your account safe.";

function renderText(d: WelcomeEmailDetails, c: Content, preview: boolean): string {
  const line = (item: Item) => `${item.lead} ${item.body}`;
  const width = Math.max(...c.account.map(([label]) => label.length)) + 2;
  return [
    ...(preview ? [PREVIEW_NOTE, ""] : []),
    "Welcome to Payvify",
    "",
    `Hi ${d.username}, ${c.intro}`,
    "",
    "YOUR ACCOUNT",
    ...c.account.map(([label, value]) => `  ${(label + ":").padEnd(width)} ${value}`),
    "",
    "HOW PAYVIFY WORKS",
    ...c.howItWorks.map((item) => `- ${line(item)}`),
    "",
    "THREE STEPS TO YOUR FIRST PAYMENT",
    ...c.steps.map((item, i) => `${i + 1}. ${line(item)}`),
    "",
    `Open your dashboard: ${c.links.dashboard}`,
    `Guides: ${c.links.guides}`,
    `API documentation: ${c.links.docs}`,
    "",
    "KEEP YOUR ACCOUNT SAFE",
    ...c.safety.map((item) => `- ${line(item)}`),
    "",
    c.notYou.lead.toUpperCase(),
    c.notYou.body,
    "",
    "--",
    `Payvify, non-custodial crypto payments - ${c.links.home}`,
    FOOTER_REASON,
    "",
  ].join("\n");
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";

function bodyHtml(item: Item): string {
  const escaped = escapeHtml(item.body);
  if (!item.link) return escaped;
  const anchor = `<a href="${escapeHtml(item.link.href)}" style="color:#047857;">${escapeHtml(item.link.text)}</a>`;
  return escaped.split(escapeHtml(item.link.text)).join(anchor);
}

function itemsHtml(items: Item[], marker: (index: number) => string): string {
  const rows = items
    .map(
      (item, i) =>
        `<tr><td valign="top" style="width:26px;padding:0 0 12px;font-family:${FONT};font-size:14px;line-height:1.6;color:#059669;font-weight:700;">${marker(i)}</td>` +
        `<td style="padding:0 0 12px;font-family:${FONT};font-size:14px;line-height:1.6;color:#334155;">` +
        `<strong style="color:#0f172a;">${escapeHtml(item.lead)}</strong> ${bodyHtml(item)}</td></tr>`
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">${rows}</table>`;
}

function headingHtml(text: string): string {
  return `<h2 style="margin:0 0 12px;font-family:${FONT};font-size:16px;line-height:1.4;color:#0f172a;">${escapeHtml(text)}</h2>`;
}

function renderHtml(d: WelcomeEmailDetails, c: Content, preview: boolean): string {
  const accountRows = c.account
    .map(([label, value], i) => {
      const border = i < c.account.length - 1 ? "border-bottom:1px solid #e2e8f0;" : "";
      return (
        `<tr><td style="padding:10px 14px;${border}font-family:${FONT};font-size:13px;color:#64748b;width:38%;">${escapeHtml(label)}</td>` +
        `<td style="padding:10px 14px;${border}font-family:${MONO};font-size:13px;color:#0f172a;word-break:break-all;">${escapeHtml(value)}</td></tr>`
      );
    })
    .join("");

  const previewBanner = preview
    ? `<tr><td style="padding:0 0 12px;"><div style="padding:12px 16px;border-radius:8px;background:#fef3c7;border:1px solid #f59e0b;font-family:${FONT};font-size:13px;line-height:1.5;color:#78350f;">${escapeHtml(PREVIEW_NOTE)}</div></td></tr>`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>Welcome to Payvify</title>
</head>
<body style="margin:0;padding:0;background:#f3f5f7;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(PREHEADER)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f5f7;">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
<tr><td style="padding:0 4px 16px;font-family:${FONT};font-size:20px;font-weight:700;letter-spacing:-0.01em;color:#0f172a;">Payvify</td></tr>
${previewBanner}
<tr><td style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:32px 28px;">
<h1 style="margin:0 0 12px;font-family:${FONT};font-size:22px;line-height:1.3;color:#0f172a;">Welcome to Payvify</h1>
<p style="margin:0 0 24px;font-family:${FONT};font-size:15px;line-height:1.6;color:#334155;">Hi <strong style="color:#0f172a;">${escapeHtml(d.username)}</strong>, ${escapeHtml(c.intro)}</p>
${headingHtml("Your account")}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 28px;border:1px solid #e2e8f0;border-radius:8px;border-collapse:separate;">${accountRows}</table>
${headingHtml("How Payvify works")}
${itemsHtml(c.howItWorks, () => "&#8226;")}
${headingHtml("Three steps to your first payment")}
${itemsHtml(c.steps, (i) => `${i + 1}.`)}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px;">
<tr><td style="border-radius:8px;background:#059669;"><a href="${escapeHtml(c.links.dashboard)}" style="display:inline-block;padding:12px 22px;font-family:${FONT};font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px;">Open your dashboard</a></td></tr>
</table>
<p style="margin:0 0 28px;font-family:${FONT};font-size:13px;line-height:1.6;color:#475569;">Read the <a href="${escapeHtml(c.links.guides)}" style="color:#047857;">guides</a> or the <a href="${escapeHtml(c.links.docs)}" style="color:#047857;">API documentation</a>.</p>
${headingHtml("Keep your account safe")}
${itemsHtml(c.safety, () => "&#8226;")}
<div style="padding:16px 18px;border-radius:8px;background:#f8fafc;border:1px solid #e2e8f0;font-family:${FONT};font-size:13px;line-height:1.6;color:#334155;"><strong style="color:#0f172a;">${escapeHtml(c.notYou.lead)}</strong> ${bodyHtml(c.notYou)}</div>
</td></tr>
<tr><td style="padding:20px 8px 0;font-family:${FONT};font-size:12px;line-height:1.6;color:#64748b;text-align:center;">Payvify, non-custodial crypto payments &middot; <a href="${escapeHtml(c.links.home)}" style="color:#64748b;">${escapeHtml(c.links.home.replace(/^https:\/\//, ""))}</a><br>${escapeHtml(FOOTER_REASON)}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

export function buildWelcomeEmail(
  details: WelcomeEmailDetails,
  options: { baseUrl?: string | null; preview?: boolean } = {}
): WelcomeEmailContent {
  const base = welcomeEmailBaseUrl(options.baseUrl);
  const preview = Boolean(options.preview);
  const content = buildContent(details, base);
  return {
    subject: preview ? `[Preview] ${WELCOME_EMAIL_SUBJECT}` : WELCOME_EMAIL_SUBJECT,
    text: renderText(details, content, preview),
    html: renderHtml(details, content, preview),
  };
}
