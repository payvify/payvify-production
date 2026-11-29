// The Telegram hub end to end, through the application's real code, inside one
// database transaction that is rolled back. Calls to api.telegram.org are
// intercepted and recorded; nothing is sent to Telegram.
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { readFileSync } from "node:fs";
import { Client } from "pg";

let failed = 0;
function check(ok: boolean, label: string) {
  console.log(`${ok ? "   ok " : "   FAIL"} ${label}`);
  if (!ok) failed++;
}

type Sent = { method: string; body: Record<string, unknown> };
const sent: Sent[] = [];
// Work started after a response (alerts) is awaited before counting messages.
const deferred = new Set<Promise<void>>();
(globalThis as any).__payvifyDeferredTasks = deferred;
async function drain() {
  for (let i = 0; i < 100 && deferred.size > 0; i++) await Promise.allSettled([...deferred]);
}
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
  const url = typeof input === "string" ? input : (input as { url?: string })?.url || String(input);
  if (url.includes("api.telegram.org")) {
    const method = url.split("/").pop() || "";
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    sent.push({ method, body });
    const result =
      method === "getMe" ? { id: 1, is_bot: true, username: "PayvifyAlertsBot" } :
      method === "getWebhookInfo" ? { url: "https://payvify.io/api/telegram/webhook", pending_update_count: 0 } :
      method === "sendMessage" ? { message_id: sent.length } : true;
    return new Response(JSON.stringify({ ok: true, result }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  return realFetch(input as RequestInfo, init);
}) as typeof fetch;
const messagesTo = (chatId: string) =>
  sent.filter((s) => s.method === "sendMessage" && String(s.body.chat_id) === chatId).map((s) => String(s.body.text));
const lastTo = (chatId: string) => messagesTo(chatId).slice(-1)[0] || "";

function between(source: string, start: string, end: string): string {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  if (a < 0 || b < 0) throw new Error("marker not found: " + start.slice(0, 30));
  return source.slice(a + start.length, b);
}

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  await client.query("BEGIN");
  await client.query("SET LOCAL statement_timeout = '60s'");
  const q = (sql: any, params?: any) => (params === undefined ? client.query(sql) : client.query(sql, params));
  (globalThis as any).__payvifyPgPool = { query: q, connect: async () => ({ query: q, release: () => undefined }), on: () => undefined };

  try {
    // The hub's tables are part of the live schema. The application's start-up
    // schema work is skipped so the test takes no lock on a table in use.
    (globalThis as any).__payvifyDbReady = true;

    const db = await import("../../src/lib/db");
    const hub = await import("../../src/lib/telegram-hub");
    const notify = await import("../../src/lib/telegram-notify");
    const route = await import("../../src/app/api/telegram/webhook/route");
    const { invalidateRuntimeConfigCache } = await import("../../src/lib/runtime-config");

    // ---------- webhook registration ----------
    console.log("[webhook registration]");
    const reg = await hub.registerTelegramWebhook();
    const setCall = sent.find((s) => s.method === "setWebhook");
    const secret = await hub.getStoredWebhookSecret();
    check(reg.ok && Boolean(secret), "registering stores a secret and reports success");
    check(
      setCall?.body.url === "https://payvify.io/api/telegram/webhook" && setCall?.body.secret_token === secret && JSON.stringify(setCall?.body.allowed_updates) === '["message"]',
      "Telegram is given our URL, that secret, and only message updates"
    );
    check(await hub.isTelegramWebhookActive(), "the webhook counts as active");

    const post = (body: unknown, secretHeader?: string) =>
      route.POST(new Request("https://payvify.io/api/telegram/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(secretHeader ? { "X-Telegram-Bot-Api-Secret-Token": secretHeader } : {}) },
        body: JSON.stringify(body),
      }));
    const update = (chatId: number, text: string, type = "private", username = "e2euser") => ({
      update_id: Math.floor(Math.random() * 1e9),
      message: { message_id: 1, chat: { id: chatId, type }, from: { id: chatId, username, first_name: "E2E" }, text },
    });

    console.log("[webhook authentication]");
    check((await post(update(111, "/help"))).status === 401, "a request without the secret is refused");
    check((await post(update(111, "/help"), "wrong-secret")).status === 401, "a request with a wrong secret is refused");
    const before = sent.length;
    check((await post(update(111, "/help"), secret!)).status === 200, "a request with the secret is accepted");
    check(sent.length > before && /Commands:/.test(lastTo("111")), "and the bot answers /help");

    // ---------- a merchant without 2FA ----------
    const tag = Date.now().toString(36);
    const tmplUser = await db.queryOne<any>("SELECT * FROM users ORDER BY created_at ASC LIMIT 1");
    const tmplStore = await db.queryOne<any>("SELECT * FROM merchants ORDER BY created_at ASC LIMIT 1");
    const user = { ...tmplUser, id: `usr_e2e_${tag}`, username: `e2e_${tag}`, role: "merchant", two_fa_enabled: 0, telegram_chat_id: null, telegram_prefs: null, referral_code: null, referred_by_user_id: null };
    const store = { ...tmplStore, id: `mrc_e2e_${tag}`, user_id: user.id, name: "E2E Telegram Store", api_key_hash: `e2e_${tag}`, callback_url: null };
    for (const [table, row] of [["users", user], ["merchants", store]] as const) {
      const cols = Object.keys(row).filter((k) => !["telegram_username", "telegram_pending_chat_id", "telegram_pending_username", "telegram_pending_at"].includes(k));
      await db.execute(`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")})`, cols.map((k) => (row as any)[k]));
    }
    const reload = () => db.queryOne<any>("SELECT * FROM users WHERE id = $1", [user.id]);

    console.log("[one-click linking]");
    const link = await hub.createTelegramLink(user, "merchant");
    check(link.ok && link.url.startsWith("https://t.me/PayvifyAlertsBot?start=lnk"), "a link to the bot with a one-time token is created");
    const token = link.ok ? link.url.split("start=")[1] : "";

    await post(update(-100777, `/start ${token}`, "group"), secret!);
    check(/private chat/.test(lastTo("-100777")) && !(await reload()).telegram_chat_id, "the link does nothing from a group chat");

    await post(update(111, `/start ${token}`), secret!);
    let u = await reload();
    check(u.telegram_chat_id === "111" && u.telegram_username === "e2euser", "opening the link from a private chat connects that chat");
    check(/Connected to the Payvify account/.test(lastTo("111")), "and the bot confirms it");

    await post(update(333, `/start ${token}`), secret!);
    check(/expired or was already used/.test(lastTo("333")) && (await reload()).telegram_chat_id === "111", "the same link cannot be used a second time");

    const second = await hub.createTelegramLink(user, "merchant");
    const third = await hub.createTelegramLink(user, "merchant");
    await post(update(444, `/start ${second.ok ? second.url.split("start=")[1] : ""}`), secret!);
    check(/expired or was already used/.test(lastTo("444")), "a newer link cancels an older unused one");
    await db.execute("UPDATE telegram_link_tokens SET expires_at = $1 WHERE user_id = $2 AND used_at IS NULL", [new Date(Date.now() - 1000).toISOString(), user.id]);
    await post(update(555, `/start ${third.ok ? third.url.split("start=")[1] : ""}`), secret!);
    check(/expired or was already used/.test(lastTo("555")), "an expired link is refused");

    await post(update(111, "/status"), secret!);
    check(new RegExp(`account e2e_${tag}`).test(lastTo("111")) && /not enabled/.test(lastTo("111")), "/status names the account and its 2FA state");
    await post(update(666, "/status"), secret!);
    check(/not connected/.test(lastTo("666")), "/status from an unknown chat says it is not connected");

    // ---------- an account with 2FA: the chat is a second factor ----------
    console.log("[2FA account]");
    await db.execute("UPDATE users SET two_fa_enabled = 1 WHERE id = $1", [user.id]);
    const l2 = await hub.createTelegramLink(user, "merchant");
    await post(update(222, `/start ${l2.ok ? l2.url.split("start=")[1] : ""}`, "private", "newphone"), secret!);
    u = await reload();
    check(u.telegram_chat_id === "111", "a new chat does NOT replace the 2FA chat");
    check(u.telegram_pending_chat_id === "222" && u.telegram_pending_username === "newphone", "it is recorded as waiting for confirmation");
    check(/confirm the switch with a code from your current chat/.test(lastTo("222")), "and the new chat is told what to do");
    const pendingEvent = await db.queryOne<any>("SELECT event_type FROM security_logs WHERE user_id = $1 AND event_type = 'TELEGRAM_LINK_PENDING'", [user.id]);
    check(Boolean(pendingEvent), "the attempt is written to the security log");
    await db.execute("UPDATE users SET two_fa_enabled = 0, telegram_pending_chat_id = NULL WHERE id = $1", [user.id]);

    // ---------- the operator's chat ----------
    console.log("[admin chat]");
    const admin = await db.queryOne<any>("SELECT * FROM users WHERE role = 'super_admin' LIMIT 1");
    const al = await hub.createTelegramLink(admin, "admin");
    await post(update(999, `/start ${al.ok ? al.url.split("start=")[1] : ""}`, "private", "operator"), secret!);
    const pendingAdmin = await hub.getPendingAdminChat();
    const runtimeAfter = await db.queryOne<any>("SELECT value FROM system_settings WHERE key = 'telegram_admin_chat_id'");
    check(pendingAdmin?.chatId === "999" && (runtimeAfter?.value || "") !== "999", "an operator link only offers the chat; it is not active until saved with the PIN");
    const mal = await hub.createTelegramLink(user, "admin");
    await post(update(998, `/start ${mal.ok ? mal.url.split("start=")[1] : ""}`), secret!);
    check(/no longer valid/.test(lastTo("998")) && (await hub.getPendingAdminChat())?.chatId === "999", "a non-operator cannot offer the operator chat");
    const recent = await hub.listRecentTelegramChats();
    check(recent.some((c) => c.chatId === "111") && !recent.some((c) => c.chatId === "-100777"), "the operator's chat list comes from our record, private chats only");

    // ---------- notifications ----------
    console.log("[notifications]");
    const template = await db.queryOne<any>("SELECT * FROM invoices ORDER BY created_at DESC LIMIT 1");
    const makeInvoice = async (over: Record<string, unknown>) => {
      const row = { ...template, id: `inv_e2etg${Math.random().toString(16).slice(2, 14)}`, merchant_id: store.id, order_id: "E2E-TG", invoice_bytes32: "0x" + Math.random().toString(16).slice(2).padEnd(64, "0").slice(0, 64), kind: "payment", tx_hash: null, paid_at: null, tx_verified_at: null, ...over };
      const cols = Object.keys(row);
      await db.execute(`INSERT INTO invoices (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")})`, cols.map((k) => (row as any)[k]));
      return row.id as string;
    };
    const paidId = await makeInvoice({ status: "paid", network: "base", currency: "USDC", settlement_mode: "router_split", fee_percent: 0.5, base_amount: 25, pay_amount: "25.00", merchant_amount: "24.875", tx_hash: "0x" + "cd".repeat(32), paid_at: new Date().toISOString() });
    let n = messagesTo("111").length;
    await notify.notifyPaymentConfirmed(paidId);
    check(messagesTo("111").length === n + 1 && /payment received/.test(lastTo("111")) && /0\.50% taken on-chain/.test(lastTo("111")), "a confirmed payment reaches the merchant's chat");

    const created = await makeInvoice({ status: "pending" });
    n = messagesTo("111").length;
    await notify.notifyInvoiceCreated(created);
    check(messagesTo("111").length === n, "invoice-created messages are off by default");
    await db.execute("UPDATE users SET telegram_prefs = $1 WHERE id = $2", [JSON.stringify({ invoice_created: true, payment_confirmed: false }), user.id]);
    await notify.notifyInvoiceCreated(created);
    check(messagesTo("111").length === n + 1 && /invoice created/.test(lastTo("111")) && /\/pay\/inv_/.test(lastTo("111")), "and arrive once switched on");
    n = messagesTo("111").length;
    await notify.notifyPaymentConfirmed(paidId);
    check(messagesTo("111").length === n, "a switched-off category is not sent");

    await db.execute("UPDATE users SET telegram_prefs = $1 WHERE id = $2", [JSON.stringify({ invoice_expired: true }), user.id]);
    const expiredId = await makeInvoice({ status: "pending", expires_at: new Date(Date.now() - 60_000).toISOString() });
    const count = await db.expireOverdueInvoices();
    await drain();
    n = messagesTo("111").length;
    await notify.notifyInvoicesExpired([expiredId]);
    check(count >= 1 && messagesTo("111").length === n + 1 && /expired without payment/.test(lastTo("111")), "an expired invoice is reported");

    const btcId = await makeInvoice({ status: "confirming", network: "bitcoin", currency: "BTC", tx_hash: "ef".repeat(32) });
    n = messagesTo("111").length;
    await notify.notifyPaymentDetected(btcId);
    check(messagesTo("111").length === n + 1 && /Bitcoin payment detected/.test(lastTo("111")), "a detected Bitcoin payment is reported");

    n = messagesTo("111").length;
    await notify.notifyWebhookFailure({ invoiceId: paidId, attempt: 1, maxAttempts: 5, httpStatus: 500, targetUrl: "https://merchant.example/hook" });
    check(messagesTo("111").length === n + 1 && /attempt 1 of 5/.test(lastTo("111")), "a failed webhook is reported");

    // Operator alerts: give the operator a chat inside this transaction.
    await db.setSystemSetting("telegram_admin_chat_id", "999");
    invalidateRuntimeConfigCache();
    const m0 = messagesTo("999").length;
    await notify.notifyContactMessage({ id: "msg_e2e", name: "Bob", email: "bob@example.com", category: "sales", subject: "Hello", message: "Question about pricing", createdAt: new Date().toISOString() });
    check(messagesTo("999").length === m0 + 1 && /New contact form message/.test(lastTo("999")) && /bob@example\.com/.test(lastTo("999")), "a contact form message reaches the operator");
    const m1 = messagesTo("999").length;
    await notify.notifyPayoutWalletsChanged({ userId: user.id, storeName: store.name, ip: "86.120.4.17", userAgent: "Firefox/161.0" });
    check(messagesTo("999").length === m1 + 1 && /payout wallets changed|Payout wallets changed/i.test(lastTo("999")) && /payout wallets changed/.test(lastTo("111")), "a payout wallet change reaches the merchant and the operator");

    // ---------- sign-in from a new address ----------
    console.log("[new-address sign-in]");
    const log = (ip: string) => db.logSecurityEvent({ userId: user.id, eventType: "LOGIN_SUCCESS", ipAddress: ip, userAgent: "x", severity: "info", details: "e2e" });
    check((await notify.isNewLoginIp(user.id, "86.120.4.17")) === false, "the first sign-in ever is not an alert");
    await log("162.158.14.230");
    check((await notify.isNewLoginIp(user.id, "86.120.4.17")) === false, "older records holding Cloudflare addresses only set a baseline");
    await log("86.120.4.17");
    check((await notify.isNewLoginIp(user.id, "86.120.4.17")) === false, "a known address is not an alert");
    check((await notify.isNewLoginIp(user.id, "5.6.7.8")) === true, "an unknown address is");
    check((await notify.isNewLoginIp(user.id, "172.70.1.1")) === false, "a Cloudflare address is never reported as the visitor");
  } finally {
    await drain();
    await client.query("ROLLBACK");
    const left = await client.query("SELECT to_regclass('public.telegram_link_tokens') IS NOT NULL AS tokens_table, (SELECT COUNT(*)::int FROM users WHERE username LIKE 'e2e\\_%') AS users, (SELECT value FROM system_settings WHERE key = 'telegram_webhook_registered_at') AS webhook");
    console.log(`rolled back — tables kept: ${left.rows[0].tokens_table} | test users left: ${left.rows[0].users} | webhook setting left: ${left.rows[0].webhook ? "yes" : "no"}`);
    console.log(`Telegram API calls intercepted: ${sent.length} (none left this machine)`);
    await client.end();
  }
  console.log(failed === 0 ? "TELEGRAM HUB PASSED" : `${failed} CHECK(S) FAILED`);
}
main()
  .catch((e) => { failed++; console.log("ERR", e instanceof Error ? (e.stack || e.message).slice(0, 800) : e); })
  .finally(() => process.stdout.write("", () => process.exit(failed === 0 ? 0 : 1)));
