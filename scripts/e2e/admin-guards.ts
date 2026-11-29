// The admin safeguards end to end, inside one database transaction that is
// rolled back: the step-up (master PIN or a current 2FA code) that money
// actions now require, the affiliate payout that pays each commission once,
// and the fee-balance invoices that never reach a store webhook.
//
// The master PIN used here is a random value set for this process only. The
// payout table is a temporary copy that carries the pending unique index, so
// the live table is not locked and nothing is left behind. Telegram and email
// calls are answered locally (see _no-telegram.ts).
import "./_no-telegram";
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { Client } from "pg";
import { Wallet } from "ethers";
import { randomBytes } from "crypto";
import { readFileSync } from "fs";

let failed = 0;
function check(ok: boolean, label: string) {
  console.log(`${ok ? "   ok " : "   FAIL"} ${label}`);
  if (!ok) failed++;
}

const deferred = new Set<Promise<void>>();
(globalThis as any).__payvifyDeferredTasks = deferred;
async function drain() {
  for (let i = 0; i < 100 && deferred.size > 0; i++) await Promise.allSettled([...deferred]);
}

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  await client.query("BEGIN");
  await client.query("SET LOCAL statement_timeout = '60s'");
  await client.query("SET LOCAL lock_timeout = '3s'");
  let depth = 0;
  const txClient = {
    query: (sql: any, params?: any) => {
      const text = typeof sql === "string" ? sql.trim().toUpperCase() : "";
      if (text === "BEGIN") return client.query(`SAVEPOINT nested_${++depth}`);
      if (text === "COMMIT") return client.query(`RELEASE SAVEPOINT nested_${depth--}`);
      if (text === "ROLLBACK") return client.query(`ROLLBACK TO SAVEPOINT nested_${depth--}`);
      return params === undefined ? client.query(sql) : client.query(sql, params);
    },
    release: () => undefined,
  };
  (globalThis as any).__payvifyPgPool = { query: txClient.query, connect: async () => txClient, on: () => undefined, end: async () => undefined };

  const realFetch = globalThis.fetch;
  try {
    const db = await import("../../src/lib/db");
    const totp = await import("../../src/lib/totp");
    const stepUp = await import("../../src/lib/admin-step-up");
    const affiliates = await import("../../src/lib/affiliates");
    const webhooks = await import("../../src/lib/webhooks");
    const register = await import("../../src/app/api/auth/register/route");

    const tag = Date.now().toString(36);
    const reg = await register.POST(
      new Request("https://payvify.io/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "user-agent": "payvify-e2e/admin-guards" },
        body: JSON.stringify({
          username: `e2e_guard_${tag}`,
          password: `E2e-guard-${tag}-long-pass`,
          email: "",
          payout_wallet: Wallet.createRandom().address,
          store_name: "E2E Guard Store",
        }),
      })
    );
    await drain();
    check(reg.status === 201, "a test account is registered inside the transaction");
    const user = await db.queryOne<any>("SELECT * FROM users WHERE username = $1", [`e2e_guard_${tag}`]);
    const merchant = await db.queryOne<any>("SELECT id FROM merchants WHERE user_id = $1", [user.id]);
    if (!user || !merchant) throw new Error("test account missing");

    // ---------------------------------------------------------------- step-up
    console.log("step-up for admin money actions");
    const pin = `e2e-${randomBytes(9).toString("hex")}`;
    process.env.ADMIN_MASTER_PIN = pin;
    const req = (headers: Record<string, string> = {}) =>
      new Request("https://payvify.io/api/admin/fees", {
        method: "PATCH",
        headers: { "user-agent": "payvify-e2e/admin-guards", ...headers },
      });
    const gate = (request: Request, body: unknown = {}, requireBoth = false, u = user) =>
      stepUp.requireAdminStepUp({ request, body, user: u, action: "E2E_GUARD", target: "e2e", ip: "127.0.0.1", requireBoth });

    let res = await gate(req());
    const body0 = res ? await res.json() : null;
    check(res?.status === 403 && body0?.code === "STEP_UP_REQUIRED", "no PIN and no code: refused with STEP_UP_REQUIRED (403)");
    const rejectedRows = await db.query<{ action: string }>(
      "SELECT action FROM admin_audit_logs WHERE admin_user_id = $1 AND action = 'E2E_GUARD_STEP_UP_REJECTED'",
      [user.id]
    );
    check(rejectedRows.length === 1, "the refusal is written to the admin audit log");

    check((await gate(req({ "x-payvify-step-up-pin": pin }))) === null, "the master PIN in the header the admin UI sends: allowed");
    check((await gate(req(), { master_pin: pin })) === null, "the master PIN in the request body: allowed");
    check(
      (await gate(req({ "x-payvify-step-up-pin": "wrong" }), { master_pin: pin })) === null,
      "a PIN in the body takes precedence over the header"
    );
    res = await gate(req({ "x-payvify-step-up-pin": `${pin}x` }));
    check(res?.status === 403, "a wrong PIN: refused");
    res = await gate(req({ "x-payvify-step-up-pin": pin }), {}, true);
    check(res?.status === 403, "an action that needs both: the PIN alone is refused");

    const secret = totp.generateTotpBase32Secret();
    await totp.upsertAdmin2FaRecord({
      userId: user.id,
      totpEnabled: true,
      totpSecretEncrypted: totp.encryptTotpSecret(secret),
      totpPendingSecretEncrypted: null,
      telegramEnabled: false,
      telegramChatId: null,
      activeMode: "totp",
    });
    const withTotp = await db.queryOne<any>("SELECT * FROM users WHERE id = $1", [user.id]);
    const step = BigInt(Math.floor(Date.now() / 30000));
    const codeAt = (s: bigint) => totp.computeTotpAtCounter(totp.decodeBase32(secret), s);
    const code = codeAt(step);
    check((await gate(req({ "x-payvify-step-up-code": code }), {}, false, withTotp)) === null, "a current authenticator code: allowed");
    res = await gate(req({ "x-payvify-step-up-code": code }), {}, false, withTotp);
    check(res?.status === 403, "the same authenticator code a second time: refused (no replay)");
    check(
      (await gate(req({ "x-payvify-step-up-pin": pin, "x-payvify-step-up-code": codeAt(step + 1n) }), {}, true, withTotp)) === null,
      "an action that needs both: PIN plus a fresh code is allowed"
    );

    // Two failures so far (wrong PIN, replayed code); the limit is eight.
    for (let i = 0; i < 6; i++) await gate(req({ "x-payvify-step-up-pin": `bad-${i}` }), {}, false, withTotp);
    res = await gate(req({ "x-payvify-step-up-pin": pin }), {}, false, withTotp);
    const lockedBody = res ? await res.json() : null;
    check(
      res?.status === 403 && /Too many failed/i.test(String(lockedBody?.error)),
      "after eight wrong attempts even the right PIN is refused for 15 minutes"
    );

    // --------------------------------------------------------- affiliate payout
    console.log("affiliate payout: each commission is paid once");
    const source = readFileSync("src/lib/db.ts", "utf8");
    const migration = source.match(/key: "schema_affiliate_payout_tx_unique_v1",\s*sql: "([^"]+)"/)?.[1];
    check(Boolean(migration), "the pending unique-index migration is in db.ts");
    await client.query("CREATE TEMP TABLE affiliate_payouts (LIKE public.affiliate_payouts INCLUDING ALL)");
    await client.query(migration!);
    const tempIndex = await client.query(
      "SELECT indexdef FROM pg_indexes WHERE schemaname LIKE 'pg_temp%' AND indexname = 'idx_affiliate_payouts_chain_tx'"
    );
    check(tempIndex.rowCount === 1, "the migration builds the index (on the temporary copy)");

    const payoutAddress = Wallet.createRandom().address;
    await db.execute(
      "UPDATE users SET affiliate_payout_chain = 'base', affiliate_payout_token = 'USDC', affiliate_payout_address = $1 WHERE id = $2",
      [payoutAddress, user.id]
    );
    const cfg = await affiliates.getAffiliateProgramConfig();
    const min = cfg.minPayoutUsd;
    let n = 0;
    const addCommission = async (usd: number, createdAt = new Date()) => {
      n++;
      await db.execute(
        `INSERT INTO affiliate_commissions (id, referrer_user_id, referred_merchant_id, invoice_id, chain, token,
           invoice_usd_amount, protocol_fee_usd, commission_rate, commission_usd, status, created_at)
         VALUES ($1, $2, $3, $4, 'base', 'USDC', $5, $6, 0.2, $7, 'pending', $8)`,
        [`afc_e2e_${tag}_${n}`, user.id, merchant.id, `inv_e2e_${tag}_${n}`, usd * 1000, usd * 5, usd, createdAt.toISOString()]
      );
    };
    const pay = (txHash: string, extra: { cutoffIso?: string; expectedAmountUsd?: number } = {}) =>
      affiliates.recordAdminAffiliateBatchPayout({
        affiliateUserId: user.id,
        txHash,
        adminUserId: user.id,
        adminUsername: user.username,
        ipAddress: "127.0.0.1",
        ...extra,
      });
    const statusCounts = async () => {
      const rows = await db.query<{ status: string; n: number }>(
        "SELECT status, COUNT(*)::int AS n FROM affiliate_commissions WHERE referrer_user_id = $1 GROUP BY status",
        [user.id]
      );
      return Object.fromEntries(rows.map((r) => [r.status, Number(r.n)])) as Record<string, number>;
    };
    const payoutCount = async () =>
      Number((await client.query("SELECT COUNT(*)::int AS n FROM affiliate_payouts WHERE affiliate_user_id = $1", [user.id])).rows[0].n);
    const hex = randomBytes(32).toString("hex");

    await addCommission(Math.min(1, min / 2));
    let out = await pay(`0x${hex}`);
    check(!out.ok && out.code === "BELOW_MIN_PAYOUT", `below the $${min} minimum: refused`);

    await addCommission(min + 2);
    const lateAt = new Date(Date.now() + 60 * 60_000);
    await addCommission(7, lateAt);
    const due = Math.round((Math.min(1, min / 2) + min + 2) * 1e6) / 1e6;
    const cutoffIso = new Date().toISOString();

    out = await pay("0x1234", { cutoffIso, expectedAmountUsd: due });
    check(!out.ok && out.code === "MALFORMED_TX_HASH", "a malformed transaction hash: refused");
    out = await pay(`0x${hex}`, { cutoffIso, expectedAmountUsd: due + 1 });
    check(!out.ok && out.code === "AMOUNT_CHANGED", "the total changed since the export: refused, nothing paid");
    check((await payoutCount()) === 0 && (await statusCounts()).pending === 3, "after the refusals: no payout, all three commissions pending");

    out = await pay(`0x${hex}`, { cutoffIso, expectedAmountUsd: due });
    check(out.ok && Math.abs((out.amountUsd ?? 0) - due) < 1e-6, `the payout is recorded for exactly $${due}`);
    check(out.settledCount === 2, "two commissions are settled; the one created after the export is not");
    const paid = await db.query<{ status: string; payout_batch_id: string | null; created_at: string }>(
      "SELECT status, payout_batch_id, created_at FROM affiliate_commissions WHERE referrer_user_id = $1 ORDER BY created_at",
      [user.id]
    );
    check(
      paid.filter((r) => r.status === "paid" && r.payout_batch_id === out.payoutId).length === 2 &&
        paid.find((r) => r.created_at === lateAt.toISOString())?.status === "pending",
      "the settled ones point at the payout; the later one stays pending for next time"
    );

    await addCommission(min + 1);
    out = await pay(`0x${hex.toUpperCase()}`, { cutoffIso: new Date().toISOString() });
    check(!out.ok && out.code === "DUPLICATE_TX", "the same transaction again (other letter case): refused as a duplicate");
    const after = await statusCounts();
    check((await payoutCount()) === 1 && after.pending === 2 && after.paid === 2, "after the duplicate: still one payout, nothing else marked paid");

    // ------------------------------------------------------ fee balance webhook
    console.log("fee balance payments never reach a store webhook");
    await client.query("CREATE TEMP TABLE invoices (LIKE public.invoices INCLUDING ALL)");
    await client.query("INSERT INTO invoices SELECT * FROM public.invoices ORDER BY created_at DESC LIMIT 1");
    const feeInvoiceId = `inv_e2e_fee_${tag}`;
    await client.query(
      "UPDATE invoices SET id = $1, kind = 'fee_settlement', callback_url = 'https://hooks.example.com/e2e', status = 'paid'",
      [feeInvoiceId]
    );
    const calls: string[] = [];
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      calls.push(typeof input === "string" ? input : (input as { url?: string })?.url || String(input));
      return realFetch(input as any, init);
    }) as typeof fetch;
    const hook = await webhooks.dispatchInvoiceWebhook(feeInvoiceId);
    globalThis.fetch = realFetch;
    check(!hook.dispatched && /not sent to store webhooks/i.test(String(hook.error)), "a paid fee-balance invoice is not dispatched");
    check(!calls.some((u) => u.includes("hooks.example.com")), "no request leaves for the store's callback URL");
  } finally {
    globalThis.fetch = realFetch;
    await drain();
    await client.query("ROLLBACK");
    const left = await client.query(
      `SELECT (SELECT COUNT(*)::int FROM users WHERE username LIKE 'e2e\\_guard\\_%') AS users,
              (SELECT COUNT(*)::int FROM affiliate_commissions WHERE id LIKE 'afc\\_e2e\\_%') AS commissions,
              (SELECT COUNT(*)::int FROM admin_audit_logs WHERE action LIKE 'E2E\\_GUARD%') AS audit_rows,
              (SELECT COUNT(*)::int FROM pg_indexes WHERE indexname = 'idx_affiliate_payouts_chain_tx') AS index_rows`
    );
    const r = left.rows[0];
    console.log(
      `rolled back — test accounts left: ${r.users} | commissions: ${r.commissions} | audit rows: ${r.audit_rows} | live index rows: ${r.index_rows}`
    );
    await client.end();
  }
  console.log(failed === 0 ? "ADMIN GUARDS PASSED" : `${failed} CHECK(S) FAILED`);
}
main()
  .catch((e) => {
    failed++;
    console.log("ERR", e instanceof Error ? (e.stack || e.message).slice(0, 900) : e);
  })
  .finally(() => process.stdout.write("", () => process.exit(failed === 0 ? 0 : 1)));
