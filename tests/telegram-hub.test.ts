import { test } from "node:test";
import assert from "node:assert/strict";
import { isCloudflareIp, isValidIp, parseIpv6, resolveClientIp } from "../src/lib/client-ip";
import {
  DEFAULT_MERCHANT_TELEGRAM_PREFS,
  buildTelegramText,
  generateTelegramLinkToken,
  generateTelegramWebhookSecret,
  isWellFormedLinkToken,
  maskChatId,
  parseTelegramCommand,
  parseTelegramPrefs,
  summarizeUserAgent,
} from "../src/lib/telegram";
import {
  formatContactMessageLines,
  formatInvoiceCreatedLines,
  formatInvoiceExpiredLines,
  formatNewIpLoginLines,
  formatPaymentConfirmedLines,
  formatPaymentDetectedLines,
  formatWalletChangedLines,
  formatWebhookFailureLines,
} from "../src/lib/telegram-notify";
import { extractIncomingMessage } from "../src/lib/telegram-hub";
import type { InvoiceRow } from "../src/lib/db";

const headers = (init: Record<string, string>) => new Headers(init);

test("the visitor address is taken from Cloudflare only when Cloudflare connected", () => {
  // Through Cloudflare: Vercel reports the edge node, Cloudflare names the visitor.
  assert.equal(resolveClientIp(headers({ "x-forwarded-for": "162.158.14.230", "cf-connecting-ip": "86.120.4.17" })), "86.120.4.17");
  assert.equal(resolveClientIp(headers({ "x-forwarded-for": "172.70.247.246", "cf-connecting-ip": "2a02:2f0e:1::25" })), "2a02:2f0e:1::25");
  assert.equal(resolveClientIp(headers({ "x-forwarded-for": "2606:4700:10::ac43:1b2c", "cf-connecting-ip": "86.120.4.17" })), "86.120.4.17");
  // Sent straight to Vercel with a forged header: the forged value is ignored.
  assert.equal(resolveClientIp(headers({ "x-forwarded-for": "203.0.113.9", "cf-connecting-ip": "1.2.3.4" })), "203.0.113.9");
  // A garbage header from Cloudflare's side is not trusted either.
  assert.equal(resolveClientIp(headers({ "x-forwarded-for": "162.158.14.230", "cf-connecting-ip": "not-an-ip" })), "162.158.14.230");
  // Without Cloudflare nothing changes.
  assert.equal(resolveClientIp(headers({ "x-forwarded-for": "198.51.100.4, 10.0.0.1" })), "198.51.100.4");
  assert.equal(resolveClientIp(headers({ "x-real-ip": "198.51.100.5" })), "198.51.100.5");
  assert.equal(resolveClientIp(headers({})), "127.0.0.1");
});

test("Cloudflare ranges, including IPv6 and IPv4-mapped forms", () => {
  for (const ip of ["162.158.14.230", "172.70.247.246", "172.64.0.1", "172.71.255.255", "104.16.0.1", "131.0.72.9", "2606:4700::1", "2a06:98c0:1::1", "::ffff:162.158.1.1"]) {
    assert.equal(isCloudflareIp(ip), true, ip);
  }
  for (const ip of ["172.72.0.1", "172.63.255.255", "8.8.8.8", "86.120.4.17", "2001:db8::1", "::ffff:8.8.8.8", "", "garbage", "999.1.1.1"]) {
    assert.equal(isCloudflareIp(ip), false, ip);
  }
});

test("address parsing rejects malformed input", () => {
  assert.equal(isValidIp("86.120.4.17"), true);
  assert.equal(isValidIp("2a02:2f0e::25"), true);
  assert.equal(isValidIp("::1"), true);
  assert.equal(isValidIp("1.2.3"), false);
  assert.equal(isValidIp("1.2.3.256"), false);
  assert.equal(isValidIp("1:2:3:4:5:6:7:8:9"), false);
  assert.equal(isValidIp("1::2::3"), false);
  assert.equal(isValidIp("<script>"), false);
  assert.equal(parseIpv6("::ffff:1.2.3.4"), (0xffffn << 32n) | 0x01020304n);
});

test("commands are read the way Telegram sends them", () => {
  const token = generateTelegramLinkToken();
  assert.deepEqual(parseTelegramCommand(`/start ${token}`), { kind: "start", payload: token });
  assert.deepEqual(parseTelegramCommand(`/start@PayvifyAlertsBot ${token}`), { kind: "start", payload: token });
  assert.deepEqual(parseTelegramCommand("/start"), { kind: "start", payload: null });
  assert.deepEqual(parseTelegramCommand("/START"), { kind: "start", payload: null });
  assert.deepEqual(parseTelegramCommand("/status"), { kind: "status" });
  assert.deepEqual(parseTelegramCommand("/help"), { kind: "help" });
  assert.deepEqual(parseTelegramCommand("hello"), { kind: "other" });
  assert.deepEqual(parseTelegramCommand("/start a b"), { kind: "other" });
  // A payload with characters Telegram never sends is ignored rather than looked up.
  assert.deepEqual(parseTelegramCommand("/start ../../etc"), { kind: "start", payload: null });
});

test("link tokens fit Telegram's start parameter and are unique", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const token = generateTelegramLinkToken();
    assert.ok(token.length <= 64 && /^[A-Za-z0-9_-]+$/.test(token), token);
    assert.equal(isWellFormedLinkToken(token), true);
    seen.add(token);
  }
  assert.equal(seen.size, 200);
  assert.equal(isWellFormedLinkToken("lnkshort"), false);
  assert.equal(isWellFormedLinkToken("abc" + "A".repeat(32)), false);
  const secret = generateTelegramWebhookSecret();
  assert.ok(/^[A-Za-z0-9_-]{32,256}$/.test(secret));
});

test("preferences fall back to defaults and accept only booleans", () => {
  assert.deepEqual(parseTelegramPrefs(null), DEFAULT_MERCHANT_TELEGRAM_PREFS);
  assert.deepEqual(parseTelegramPrefs("not json"), DEFAULT_MERCHANT_TELEGRAM_PREFS);
  assert.equal(DEFAULT_MERCHANT_TELEGRAM_PREFS.invoice_created, false);
  assert.equal(DEFAULT_MERCHANT_TELEGRAM_PREFS.payment_confirmed, true);
  const p = parseTelegramPrefs(JSON.stringify({ invoice_created: true, security: false, payment_confirmed: "yes", extra: true }));
  assert.equal(p.invoice_created, true);
  assert.equal(p.security, false);
  assert.equal(p.payment_confirmed, true, "a non-boolean keeps the default");
  assert.equal((p as Record<string, unknown>).extra, undefined);
});

test("incoming updates are read defensively", () => {
  assert.equal(extractIncomingMessage(null), null);
  assert.equal(extractIncomingMessage({ edited_message: {} }), null);
  assert.equal(extractIncomingMessage({ message: { text: "/help" } }), null);
  const msg = extractIncomingMessage({
    message: { chat: { id: 582910492, type: "private" }, from: { username: "alice", first_name: "Alice" }, text: "/status" },
  });
  assert.deepEqual(msg, { chatId: "582910492", chatType: "private", username: "alice", firstName: "Alice", text: "/status" });
});

const invoice = {
  id: "inv_0123456789abcdef0123",
  order_id: "ORDER-42",
  merchant_id: "mrc_x",
  base_amount: 25,
  pay_amount: "25.00",
  pay_amount_units: "25000000",
  fee_percent: 0.5,
  fee_amount: "0.125",
  merchant_amount: "24.875",
  currency: "USDC",
  network: "base",
  settlement_mode: "router_split",
  tx_hash: "0x" + "ab".repeat(32),
  paid_at: "2026-11-29T18:00:00.000Z",
  expires_at: "2026-11-29T18:30:00.000Z",
  allow_open_amount: 0,
  status: "paid",
} as unknown as InvoiceRow;

const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;

test("payment messages state the fee the way it was actually taken", () => {
  const router = formatPaymentConfirmedLines({ invoice, storeName: "Shop", feeOwedUsd: 0 }).join("\n");
  assert.match(router, /payment received/);
  assert.match(router, /Amount: 25\.00 USDC on Base Mainnet \(USD 25\.00\)/);
  assert.match(router, /0\.50% taken on-chain/);
  assert.match(router, /Net to your wallet: USD 24\.88/);
  assert.match(router, /basescan\.org\/tx\/0xabab/);

  const direct = formatPaymentConfirmedLines({
    invoice: { ...invoice, settlement_mode: "direct_p2p", fee_percent: 0, network: "bitcoin", currency: "BTC", pay_amount: "0.01" } as InvoiceRow,
    storeName: "Shop",
    feeOwedUsd: 0.13,
  }).join("\n");
  assert.match(direct, /the full amount/);
  assert.match(direct, /USD 0\.13 added to your fee balance/);

  const none = formatPaymentConfirmedLines({
    invoice: { ...invoice, settlement_mode: "direct_p2p", fee_percent: 0 } as InvoiceRow,
    storeName: "Shop",
    feeOwedUsd: 0,
  }).join("\n");
  assert.match(none, /Platform fee: none/);
});

test("every notification is plain text without emojis and within Telegram's limit", () => {
  const all = [
    formatPaymentConfirmedLines({ invoice, storeName: "Shop", feeOwedUsd: 0 }),
    formatInvoiceCreatedLines({ ...invoice, status: "pending" } as InvoiceRow, "Shop"),
    formatInvoiceCreatedLines({ ...invoice, allow_open_amount: 1 } as InvoiceRow, "Shop"),
    formatPaymentDetectedLines({ ...invoice, network: "bitcoin", currency: "BTC" } as InvoiceRow, "Shop"),
    formatInvoiceExpiredLines(invoice, "Shop"),
    formatWebhookFailureLines({ invoice, storeName: "Shop", attempt: 1, maxAttempts: 5, httpStatus: 500, targetUrl: "https://merchant.example/hook" }),
    formatWebhookFailureLines({ invoice, storeName: "Shop", attempt: 5, maxAttempts: 5, httpStatus: null, targetUrl: "not a url" }),
    formatWalletChangedLines({ storeName: "Shop", ip: "86.120.4.17", userAgent: "Mozilla/5.0 (Windows NT 10.0) Firefox/161.0" }),
    formatNewIpLoginLines({ username: "alice", ip: "86.120.4.17", userAgent: null }),
    formatContactMessageLines({ id: "msg_1", name: "Bob", email: "b@example.com", category: "sales", subject: "Hi", message: "x".repeat(9000), createdAt: "2026-11-29T18:00:00.000Z" }),
  ];
  for (const lines of all) {
    const text = buildTelegramText(lines);
    assert.equal(EMOJI.test(text), false, text.slice(0, 80));
    assert.ok(text.length <= 4000);
    assert.ok(!/undefined|NaN|null/.test(text), text);
  }
  const failure = formatWebhookFailureLines({ invoice, storeName: "Shop", attempt: 5, maxAttempts: 5, httpStatus: null, targetUrl: "https://merchant.example/hook" }).join("\n");
  assert.match(failure, /stopped after 5 attempts/);
  assert.match(failure, /no response/);
  assert.match(formatWebhookFailureLines({ invoice, storeName: "Shop", attempt: 1, maxAttempts: 5, httpStatus: 500, targetUrl: "https://merchant.example/hook" }).join("\n"), /merchant\.example/);
});

test("small helpers", () => {
  assert.equal(maskChatId("582910492"), "****0492");
  assert.equal(maskChatId(""), "");
  assert.equal(summarizeUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:161.0) Gecko/20100101 Firefox/161.0"), "Firefox on Windows");
  assert.equal(summarizeUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit Safari/604.1"), "Safari on iOS");
  assert.equal(summarizeUserAgent(null), "unknown");
  assert.equal(buildTelegramText(["a", null, false, "b  "]), "a\nb");
});
