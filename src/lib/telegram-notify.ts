import {
  ALL_SUPPORTED_NETWORKS,
  getExplorerTxUrl,
  isUtxoNetwork,
  type NetworkKey,
} from "./chain-constants";
import { isCloudflareIp } from "./client-ip";
import { query, queryOne, type InvoiceRow, type UserRow } from "./db";
import { describeCustomerChoice } from "./invoice-rail";
import { getRuntimeConfig, sendAdminTelegramAlert } from "./runtime-config";
import {
  buildTelegramText,
  parseTelegramPrefs,
  sendTelegramMessage,
  summarizeUserAgent,
  type MerchantTelegramPrefKey,
} from "./telegram";

/**
 * Notifications sent to merchants (their linked Telegram chat, per their
 * preferences) and to the platform operator (the admin alert chat, per the
 * switches in Admin, Integrations). Every function here is best effort and
 * never throws; callers run them through deferTask so the triggering request
 * is not slowed down.
 */

function appBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io").replace(/\/$/, "");
}

function networkName(network: string | null | undefined): string {
  if (!network) return "the network the customer chooses";
  return ALL_SUPPORTED_NETWORKS[network as NetworkKey]?.name || network;
}

function txLink(invoice: Pick<InvoiceRow, "network" | "tx_hash">): string | null {
  return invoice.tx_hash && invoice.network
    ? getExplorerTxUrl(invoice.network, invoice.tx_hash)
    : null;
}

type CustomerChoiceFields = Pick<
  InvoiceRow,
  "rail_network_filter" | "rail_currency_filter" | "amount_currency" | "requested_amount"
>;

function customerChoice(invoice: CustomerChoiceFields): string {
  return describeCustomerChoice({
    network: invoice.rail_network_filter,
    currency: invoice.rail_currency_filter,
  });
}

function usd(value: number | string | null | undefined): string {
  const n = Number(value);
  return Number.isFinite(n) ? `USD ${n.toFixed(2)}` : "USD -";
}

function utcStamp(iso?: string | null): string {
  const d = iso ? new Date(iso) : new Date();
  return Number.isNaN(d.getTime()) ? "" : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function orderLine(invoice: Pick<InvoiceRow, "id" | "order_id">): string {
  return invoice.order_id ? `Invoice: ${invoice.id} (order ${invoice.order_id})` : `Invoice: ${invoice.id}`;
}

function amountLine(
  invoice: Pick<InvoiceRow, "pay_amount" | "currency" | "network" | "base_amount"> & CustomerChoiceFields
): string {
  if (!invoice.network || !invoice.currency) {
    const requested =
      invoice.amount_currency === "EUR" && invoice.requested_amount != null
        ? `EUR ${Number(invoice.requested_amount).toFixed(2)} (about ${usd(invoice.base_amount)})`
        : usd(invoice.base_amount);
    return `Amount: ${requested} (${customerChoice(invoice)})`;
  }
  return `Amount: ${invoice.pay_amount} ${invoice.currency} on ${networkName(invoice.network)} (${usd(invoice.base_amount)})`;
}

// ---------------------------------------------------------------------------
// Message texts (pure, exported for tests)
// ---------------------------------------------------------------------------

export function formatPaymentConfirmedLines(params: {
  invoice: InvoiceRow;
  storeName: string;
  /** Fee recorded on the fee balance for this payment, in USD; 0 when none. */
  feeOwedUsd: number;
}): string[] {
  const { invoice } = params;
  const feePercent = Number(invoice.fee_percent) || 0;
  const router = invoice.settlement_mode === "router_split" && feePercent > 0;
  const lines = [
    "Payvify: payment received",
    `Store: ${params.storeName}`,
    orderLine(invoice),
    amountLine(invoice),
  ];
  if (router) {
    lines.push(
      `Platform fee: ${feePercent.toFixed(2)}% taken on-chain`,
      `Net to your wallet: ${usd(invoice.merchant_amount)}`
    );
  } else if (params.feeOwedUsd > 0) {
    lines.push(
      "Net to your wallet: the full amount",
      `Platform fee: ${usd(params.feeOwedUsd)} added to your fee balance (this payment could not carry it on-chain)`
    );
  } else {
    lines.push("Net to your wallet: the full amount", "Platform fee: none");
  }
  const link = txLink(invoice);
  if (link) {
    lines.push(`Transaction: ${link}`);
  }
  lines.push(`Time: ${utcStamp(invoice.paid_at)}`);
  return lines;
}

export function formatInvoiceCreatedLines(invoice: InvoiceRow, storeName: string): string[] {
  const open = Number(invoice.allow_open_amount) === 1;
  return [
    "Payvify: invoice created",
    `Store: ${storeName}`,
    orderLine(invoice),
    open
      ? invoice.network && invoice.currency
        ? `Amount: entered by the customer, in ${invoice.currency} on ${networkName(invoice.network)}`
        : `Amount: entered by the customer (${customerChoice(invoice)})`
      : amountLine(invoice),
    `Payment page: ${appBaseUrl()}/pay/${invoice.id}`,
    `Expires: ${utcStamp(invoice.expires_at)}`,
  ];
}

/**
 * A Bitcoin, Litecoin or Dogecoin payment seen on the network, before it has
 * the confirmations it needs. (TRON payments are only counted once final, so
 * they are reported once, as received.)
 */
export function formatPaymentDetectedLines(
  invoice: InvoiceRow,
  storeName: string,
  confirmationsRequired?: number
): string[] {
  const chain = invoice.network
    ? ALL_SUPPORTED_NETWORKS[invoice.network as NetworkKey]?.shortName || invoice.network
    : "Crypto";
  const needed =
    typeof confirmationsRequired === "number" && confirmationsRequired > 0
      ? `${confirmationsRequired} block confirmation${confirmationsRequired === 1 ? "" : "s"}`
      : "block confirmations";
  return [
    `Payvify: ${chain} payment detected`,
    `Store: ${storeName}`,
    orderLine(invoice),
    amountLine(invoice),
    `Status: waiting for ${needed}. You will get another message when it is confirmed.`,
    txLink(invoice) ? `Transaction: ${txLink(invoice)}` : null,
  ].filter((line): line is string => Boolean(line));
}

export function formatInvoiceExpiredLines(invoice: InvoiceRow, storeName: string): string[] {
  return [
    "Payvify: invoice expired without payment",
    `Store: ${storeName}`,
    orderLine(invoice),
    amountLine(invoice),
    "If the customer still wants to pay, create a new invoice.",
  ];
}

export function formatWebhookFailureLines(params: {
  invoice: InvoiceRow;
  storeName: string;
  attempt: number;
  maxAttempts: number;
  httpStatus: number | null;
  targetUrl: string;
}): string[] {
  let host = params.targetUrl;
  try {
    host = new URL(params.targetUrl).host;
  } catch {
    // keep the raw value
  }
  const finalAttempt = params.attempt >= params.maxAttempts;
  return [
    finalAttempt
      ? `Payvify: webhook delivery stopped after ${params.maxAttempts} attempts`
      : `Payvify: webhook delivery failed (attempt ${params.attempt} of ${params.maxAttempts})`,
    `Store: ${params.storeName}`,
    orderLine(params.invoice),
    `Endpoint: ${host}`,
    `Result: ${params.httpStatus ? `HTTP ${params.httpStatus}` : "no response (connection failed or blocked)"}`,
    finalAttempt
      ? "Payvify will not retry this webhook. The payment itself is recorded; you can resend the webhook from your dashboard once the endpoint works."
      : "Payvify retries automatically. Check that the endpoint is reachable and returns HTTP 2xx.",
  ];
}

export function formatWalletChangedLines(params: {
  storeName: string;
  ip: string;
  userAgent: string | null;
}): string[] {
  return [
    "Payvify security: payout wallets changed",
    `Store: ${params.storeName}`,
    `From: ${params.ip} (${summarizeUserAgent(params.userAgent)})`,
    `Time: ${utcStamp()}`,
    "If this was not you, sign in, set your payout wallets back and change your password.",
  ];
}

export function formatNewIpLoginLines(params: {
  username: string;
  ip: string;
  userAgent: string | null;
}): string[] {
  return [
    "Payvify security: sign-in from a new IP address",
    `Account: ${params.username}`,
    `IP: ${params.ip}`,
    `Browser: ${summarizeUserAgent(params.userAgent)}`,
    `Time: ${utcStamp()}`,
    "If this was not you, change your password now and enable two-factor authentication.",
  ];
}

export function formatContactMessageLines(params: {
  id: string;
  name: string;
  email: string;
  category: string;
  subject: string;
  message: string;
  createdAt: string;
}): string[] {
  const body = params.message.length > 2500 ? `${params.message.slice(0, 2500)}...` : params.message;
  return [
    "New contact form message",
    `From: ${params.name} <${params.email}>`,
    `Category: ${params.category}`,
    `Subject: ${params.subject}`,
    `Received: ${utcStamp(params.createdAt)}`,
    `Reference: ${params.id}`,
    "",
    body,
  ];
}

// ---------------------------------------------------------------------------
// Delivery
// ---------------------------------------------------------------------------

async function sendToUser(
  user: Pick<UserRow, "telegram_chat_id" | "telegram_prefs" | "status"> | null,
  category: MerchantTelegramPrefKey,
  lines: string[]
): Promise<boolean> {
  if (!user || user.status !== "active") return false;
  const chatId = (user.telegram_chat_id || "").trim();
  if (!chatId) return false;
  if (!parseTelegramPrefs(user.telegram_prefs)[category]) return false;
  const runtime = await getRuntimeConfig();
  if (!runtime.telegramBotToken) return false;
  const res = await sendTelegramMessage({
    botToken: runtime.telegramBotToken,
    chatId,
    text: buildTelegramText(lines),
  });
  return res.ok;
}

async function storeAndOwner(merchantId: string): Promise<{
  storeName: string;
  user: UserRow | null;
} | null> {
  const store = await queryOne<{ name: string; user_id: string }>(
    "SELECT name, user_id FROM merchants WHERE id = $1",
    [merchantId]
  );
  if (!store) return null;
  const user = await queryOne<UserRow>("SELECT * FROM users WHERE id = $1", [store.user_id]);
  return { storeName: store.name, user };
}

export async function notifyUser(
  userId: string,
  category: MerchantTelegramPrefKey,
  lines: string[]
): Promise<boolean> {
  try {
    const user = await queryOne<UserRow>("SELECT * FROM users WHERE id = $1", [userId]);
    return await sendToUser(user, category, lines);
  } catch {
    return false;
  }
}

export async function notifyPaymentConfirmed(invoiceId: string): Promise<void> {
  try {
    const invoice = await queryOne<InvoiceRow>("SELECT * FROM invoices WHERE id = $1", [invoiceId]);
    if (!invoice || invoice.status !== "paid") return;
    const owner = await storeAndOwner(invoice.merchant_id);
    if (!owner) return;

    if (invoice.kind === "fee_settlement") {
      await sendToUser(owner.user, "payment_confirmed", [
        "Payvify: fee balance payment received",
        `Amount: ${invoice.pay_amount} ${invoice.currency} (${usd(invoice.base_amount)})`,
        "Your fee balance has been credited. Payment methods paused by the balance are available again.",
      ]);
      await sendAdminTelegramAlert("paymentConfirmed", [
        `Fee balance paid by store "${owner.storeName}"`,
        `Amount: ${usd(invoice.base_amount)} in ${invoice.currency} on ${networkName(invoice.network)}`,
      ]);
      return;
    }

    const owed = await queryOne<{ amount: string }>(
      "SELECT amount_usd::text AS amount FROM fee_ledger WHERE invoice_id = $1 AND kind = 'accrual' LIMIT 1",
      [invoice.id]
    );
    const feeOwedUsd = Number(owed?.amount ?? 0) || 0;
    await sendToUser(
      owner.user,
      "payment_confirmed",
      formatPaymentConfirmedLines({ invoice, storeName: owner.storeName, feeOwedUsd })
    );

    const runtime = await getRuntimeConfig();
    const adminLines = [
      `Payment confirmed for store "${owner.storeName}"`,
      `${invoice.pay_amount} ${invoice.currency} on ${networkName(invoice.network)} (${usd(invoice.base_amount)})`,
      `Fee: ${
        invoice.settlement_mode === "router_split" && Number(invoice.fee_percent) > 0
          ? `${Number(invoice.fee_percent).toFixed(2)}% on-chain`
          : feeOwedUsd > 0
            ? `${usd(feeOwedUsd)} added to the store's fee balance`
            : "none"
      }`,
      txLink(invoice) ? `Tx: ${txLink(invoice)}` : "",
    ].filter(Boolean);
    await sendAdminTelegramAlert("paymentConfirmed", adminLines);
    if (Number(invoice.base_amount) >= runtime.alerts.largeInvoiceThresholdUsd) {
      await sendAdminTelegramAlert("largeInvoicePaid", [
        `Large Invoice Settled: ${invoice.id}`,
        `Amount: $${Number(invoice.base_amount).toFixed(2)} (${invoice.pay_amount} ${invoice.currency})`,
        `Network: ${invoice.network}`,
      ]);
    }
  } catch {
    // best effort
  }
}

export async function notifyInvoiceCreated(invoiceId: string): Promise<void> {
  try {
    const invoice = await queryOne<InvoiceRow>("SELECT * FROM invoices WHERE id = $1", [invoiceId]);
    if (!invoice || invoice.kind === "fee_settlement") return;
    const owner = await storeAndOwner(invoice.merchant_id);
    if (!owner) return;
    await sendToUser(owner.user, "invoice_created", formatInvoiceCreatedLines(invoice, owner.storeName));
  } catch {
    // best effort
  }
}

/**
 * Sent once, when a Bitcoin, Litecoin or Dogecoin payment is first matched but
 * still needs confirmations (see markInvoiceConfirming).
 */
export async function notifyPaymentDetected(invoiceId: string): Promise<void> {
  try {
    const invoice = await queryOne<InvoiceRow>("SELECT * FROM invoices WHERE id = $1", [invoiceId]);
    if (!invoice || !invoice.network || !isUtxoNetwork(invoice.network) || invoice.status !== "confirming") return;
    if (invoice.kind === "fee_settlement") return;
    const owner = await storeAndOwner(invoice.merchant_id);
    if (!owner) return;
    const runtime = await getRuntimeConfig();
    await sendToUser(
      owner.user,
      "payment_detected",
      formatPaymentDetectedLines(
        invoice,
        owner.storeName,
        runtime.confirmationsRequired[invoice.network as NetworkKey]
      )
    );
  } catch {
    // best effort
  }
}

/** Expired invoices come in batches from the expiry sweep; each is reported once. */
export async function notifyInvoicesExpired(invoiceIds: string[]): Promise<void> {
  for (const id of invoiceIds.slice(0, 25)) {
    try {
      const invoice = await queryOne<InvoiceRow>("SELECT * FROM invoices WHERE id = $1", [id]);
      if (!invoice || invoice.status !== "expired" || invoice.kind === "fee_settlement") continue;
      const owner = await storeAndOwner(invoice.merchant_id);
      if (!owner) continue;
      await sendToUser(owner.user, "invoice_expired", formatInvoiceExpiredLines(invoice, owner.storeName));
    } catch {
      // next invoice
    }
  }
}

export async function notifyWebhookFailure(params: {
  invoiceId: string;
  attempt: number;
  maxAttempts: number;
  httpStatus: number | null;
  targetUrl: string;
}): Promise<void> {
  try {
    const invoice = await queryOne<InvoiceRow>("SELECT * FROM invoices WHERE id = $1", [params.invoiceId]);
    if (!invoice) return;
    const owner = await storeAndOwner(invoice.merchant_id);
    if (!owner) return;
    await sendToUser(
      owner.user,
      "webhook_failures",
      formatWebhookFailureLines({ ...params, invoice, storeName: owner.storeName })
    );
  } catch {
    // best effort
  }
}

export async function notifyPayoutWalletsChanged(params: {
  userId: string;
  storeName: string;
  ip: string;
  userAgent: string | null;
}): Promise<void> {
  try {
    const lines = formatWalletChangedLines(params);
    await notifyUser(params.userId, "security", lines);
    const user = await queryOne<{ username: string }>("SELECT username FROM users WHERE id = $1", [params.userId]);
    await sendAdminTelegramAlert("securityAlerts", [
      `Payout wallets changed by ${user?.username || params.userId}`,
      `Store: ${params.storeName}`,
      `From: ${params.ip}`,
    ]);
  } catch {
    // best effort
  }
}

/**
 * Whether a successful sign-in comes from an address this account has not used
 * before. Records made before the real visitor address was available hold
 * Cloudflare addresses; they are ignored, so the first sign-in after that
 * change sets the baseline instead of raising an alert.
 */
export async function isNewLoginIp(userId: string, ip: string): Promise<boolean> {
  if (!ip || isCloudflareIp(ip) || ip === "127.0.0.1") return false;
  const rows = await query<{ ip_address: string }>(
    `SELECT DISTINCT ip_address FROM security_logs
     WHERE user_id = $1
       AND event_type IN ('LOGIN_SUCCESS', 'LOGIN_2FA_VERIFIED', 'LOGIN_ADMIN_2FA_ENROLLMENT_REQUIRED')
       AND created_at > $2
     LIMIT 500`,
    [userId, new Date(Date.now() - 180 * 24 * 60 * 60_000).toISOString()]
  );
  const known = rows
    .map((r) => (r.ip_address || "").trim())
    .filter((value) => value && !isCloudflareIp(value) && value !== "127.0.0.1");
  if (known.length === 0) return false;
  return !known.includes(ip);
}

export async function notifyLoginFromNewIp(params: {
  user: Pick<UserRow, "id" | "username" | "role">;
  ip: string;
  userAgent: string | null;
}): Promise<void> {
  try {
    const lines = formatNewIpLoginLines({
      username: params.user.username,
      ip: params.ip,
      userAgent: params.userAgent,
    });
    if (params.user.role === "super_admin") {
      await sendAdminTelegramAlert("securityAlerts", lines);
    } else {
      await notifyUser(params.user.id, "security", lines);
    }
  } catch {
    // best effort
  }
}

export async function notifyContactMessage(params: {
  id: string;
  name: string;
  email: string;
  category: string;
  subject: string;
  message: string;
  createdAt: string;
}): Promise<void> {
  try {
    await sendAdminTelegramAlert("contactForm", formatContactMessageLines(params));
  } catch {
    // best effort
  }
}
