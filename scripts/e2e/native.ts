// Native coins (ETH, POL, BNB) end to end, through the application's real code
// and routes, inside one database transaction that is rolled back. Base runs on
// a local copy of mainnet ("npm run e2e:fork" with FORK_URL), so real ETH
// transfers are sent and verified; the other networks are only priced.
// Telegram and email calls are answered locally (see _no-telegram.ts).
import "./_no-telegram";
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { ethers } from "ethers";
import { withTimeout } from "./_timeout";

const LOCAL = "http://127.0.0.1:8545";
let failed = 0;
function check(ok: boolean, label: string, detail?: unknown) {
  console.log(`${ok ? "   ok " : "   FAIL"} ${label}${!ok && detail !== undefined ? `  -> ${JSON.stringify(detail, (_k, v) => (typeof v === "bigint" ? v.toString() : v)).slice(0, 300)}` : ""}`);
  if (!ok) failed++;
}
const deferred = new Set<Promise<void>>();
(globalThis as any).__payvifyDeferredTasks = deferred;
async function drain() {
  for (let i = 0; i < 100 && deferred.size > 0; i++) await Promise.allSettled([...deferred]);
}
setTimeout(() => {
  console.log("TIMEOUT: stopping; the database rolls the transaction back.");
  process.exit(1);
}, 420_000).unref();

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

  // Base reads go to the local copy.
  const cand = (url: string) => ({ id: null, label: "test", url, priority: 1, failureCount: 0, inCooldown: false });
  const rpcPool = ((globalThis as any).__payvifyRpcPoolCache ||= new Map());
  rpcPool.set("base", { expiresAt: Date.now() + 3600_000, candidates: [cand(LOCAL)] });

  try {
    const db = await import("../../src/lib/db");
    const invoices = await import("../../src/lib/invoices");
    const { verifyAndSettleInvoice } = await import("../../src/lib/invoice-verification");
    const route = await import("../../src/app/api/v1/invoices/[invoice_id]/route");
    const runtime = await (await import("../../src/lib/runtime-config")).getRuntimeConfig();

    const provider = new ethers.JsonRpcProvider(LOCAL);
    await provider.send("hardhat_mine", ["0x1"]);
    const [payer] = (await provider.send("eth_accounts", [])) as string[];
    const mine = (n = runtime.confirmationsRequired.base + 2) => provider.send("hardhat_mine", ["0x" + n.toString(16)]);
    const send = (to: string, value: bigint) =>
      withTimeout(
        (async () => {
          const hash: string = await provider.send("eth_sendTransaction", [{ from: payer, to, value: "0x" + value.toString(16) }]);
          const receipt = await provider.waitForTransaction(hash);
          if (!receipt || receipt.status !== 1) throw new Error("transfer reverted");
          return hash;
        })(),
        "Sending ETH on the local chain copy"
      );

    // ---------- a store that is not the platform ----------
    const tag = Date.now().toString(36);
    const tmplUser = await db.queryOne<any>("SELECT * FROM users ORDER BY created_at ASC LIMIT 1");
    const tmplStore = await db.queryOne<any>("SELECT * FROM merchants ORDER BY created_at ASC LIMIT 1");
    const merchantEvm = ethers.Wallet.createRandom().address.toLowerCase();
    const user = { ...tmplUser, id: `usr_e2e_${tag}`, username: `e2e_native_${tag}`, role: "merchant", status: "active", referral_code: null, referred_by_user_id: null, telegram_chat_id: null };
    const store = {
      ...tmplStore, id: `mrc_e2e_${tag}`, user_id: user.id, name: "E2E Native Store", api_key_hash: `e2e_${tag}`, callback_url: null,
      default_settlement_mode: "auto", allow_direct_settlement: 1,
      wallet_base: merchantEvm, wallet_polygon: merchantEvm, wallet_arbitrum: merchantEvm, wallet_bsc: merchantEvm, wallet_base_sepolia: merchantEvm,
      solana_payout_address: "", bitcoin_payout_address: "",
    };
    for (const [table, row] of [["users", user], ["merchants", store]] as const) {
      const cols = Object.keys(row);
      await db.execute(`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")})`, cols.map((k) => (row as any)[k]));
    }
    const merchant = (await db.queryOne<any>("SELECT * FROM merchants WHERE id = $1", [store.id]))!;
    let n = 0;
    const create = (input: Record<string, unknown>) =>
      invoices.createInvoiceForMerchant(merchant, { order_id: `E2E-N-${++n}`, amount: 25, ...input } as any).then((c) => c.invoice);
    const load = (id: string) => db.queryOne<any>("SELECT * FROM invoices WHERE id = $1", [id]);
    const submit = async (id: string, txHash: string) => {
      const res = await route.POST(
        new Request(`https://payvify.io/api/v1/invoices/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "submit_tx", tx_hash: txHash }) }),
        { params: Promise.resolve({ invoice_id: id }) }
      );
      const data = await res.json();
      await drain();
      return { status: res.status, data };
    };

    console.log("[an ETH invoice on Base]");
    const before = await send(ethers.Wallet.createRandom().address, 1n); // mined before the invoices below
    let inv = await create({ currency: "ETH", network: "base" });
    check(inv.token_address === "native_eth" && Number(inv.token_decimals) === 18, "the asset is Base's native ETH");
    check(inv.settlement_mode === "direct_p2p" && inv.router_address === null && Number(inv.fee_percent) === 0, "paid straight to the store: the router moves tokens only");
    check(/^0\.\d{1,8}$/.test(inv.pay_amount) && BigInt(inv.pay_amount_units) % 10n ** 10n === 0n, "the amount has at most 8 decimals", inv.pay_amount);
    check(Boolean(inv.created_block), "the starting block is recorded");
    const due = BigInt(inv.pay_amount_units);

    console.log("[the checks that protect it]");
    let r = await submit(inv.id, before);
    check(r.status === 200 && (await load(inv.id)).status === "pending" && (await load(inv.id)).tx_hash === null, "a transaction older than the invoice is dropped; the invoice stays pending", r.data.status);
    const under = await send(merchantEvm, due - 1n);
    await mine();
    r = await submit(inv.id, under);
    check((await load(inv.id)).status === "pending" && (await load(inv.id)).tx_hash === null, "one wei short: not accepted, and the hash is dropped");
    const elsewhere = await send(ethers.Wallet.createRandom().address, due);
    await mine();
    r = await submit(inv.id, elsewhere);
    check((await load(inv.id)).status === "pending", "the right amount to someone else: not accepted");
    check((await verifyAndSettleInvoice((await load(inv.id))!)).status === "pending", "without a hash there is nothing to look for");

    console.log("[paying it]");
    const paid = await send(merchantEvm, due);
    await mine();
    r = await submit(inv.id, paid);
    inv = await load(inv.id);
    check(r.status === 200 && inv.status === "paid" && inv.tx_hash.toLowerCase() === paid.toLowerCase(), "the exact amount to the store: paid", { status: inv.status, api: r.data.status });
    const owed = await db.query<any>("SELECT amount_usd::text AS a FROM fee_ledger WHERE invoice_id = $1 AND kind = 'accrual'", [inv.id]);
    check(owed.length === 1 && Math.abs(Number(owed[0].a) - 0.125) < 1e-6, "0.50% of $25 is recorded on the fee balance", owed);

    const second = await create({ currency: "ETH", network: "base" });
    r = await submit(second.id, paid);
    check(r.status === 409 && r.data.code === "TX_REPLAY_REJECTED", "the same transaction cannot pay a second invoice", r.data);
    const over = await send(merchantEvm, BigInt(second.pay_amount_units) + 10n ** 15n);
    await mine();
    await submit(second.id, over);
    check((await load(second.id)).status === "paid", "paying a little more is accepted");

    console.log("[a wrong hash on token invoices is dropped too]");
    const direct = await create({ currency: "USDC", network: "base", settlement_mode: "direct_p2p" });
    check(direct.settlement_mode === "direct_p2p", "a direct USDC invoice (the store may skip the router)");
    await submit(direct.id, paid);
    check((await load(direct.id)).status === "pending" && (await load(direct.id)).tx_hash === null, "an unrelated transaction is dropped, the invoice is pending again");
    const routed = await create({ currency: "USDC", network: "base", settlement_mode: "router_split" });
    await submit(routed.id, paid);
    check((await load(routed.id)).status === "pending" && (await load(routed.id)).tx_hash === null, "the same on a router invoice");

    console.log("[the other networks]");
    for (const [network, currency] of [["polygon", "POL"], ["bsc", "BNB"], ["arbitrum", "ETH"]] as const) {
      const other = await create({ currency, network });
      check(other.token_address === `native_${currency.toLowerCase()}` && BigInt(other.pay_amount_units) > 0n && other.settlement_mode === "direct_p2p", `${currency} on ${network}: priced at ${other.pay_amount} ${currency}`);
    }

    console.log("[offered when the customer chooses]");
    const universal = (await invoices.createInvoiceForMerchant(merchant, { order_id: `E2E-N-${++n}`, amount: 25 } as any)).invoice;
    const options = await invoices.listCustomerRailOptions(universal);
    const native = options.filter((o) => ["ETH", "POL", "BNB"].includes(o.currency));
    console.log("        " + native.map((o) => `${o.network}/${o.currency}=${o.available ? o.pay_amount : "x:" + o.reason}`).join("  "));
    check(native.length === 4 && native.every((o) => o.available && o.pay_amount_exact === false && o.token_standard.startsWith("Native ")), "ETH on Base and Arbitrum, POL and BNB: four native options");

    console.log("[the background sweep skips native invoices without a hash]");
    const pendingEth = await create({ currency: "ETH", network: "base" });
    const source = readFileSync("src/lib/invoice-verification.ts", "utf8").split(String.fromCharCode(13)).join("");
    const a = source.indexOf("`SELECT * FROM invoices\n     WHERE");
    const where = source.slice(a + "`SELECT * FROM invoices\n     WHERE".length, source.indexOf("ORDER BY", a));
    const swept = await db.query<any>(`SELECT id FROM invoices WHERE ${where} AND id = $2`, [new Date(Date.now() - 26 * 3600_000).toISOString(), pendingEth.id]);
    check(swept.length === 0, "not picked up");
  } finally {
    await drain();
    await client.query("ROLLBACK");
    const left = await client.query("SELECT (SELECT COUNT(*)::int FROM users WHERE username LIKE 'e2e\\_native\\_%') AS users, (SELECT COUNT(*)::int FROM invoices WHERE order_id LIKE 'E2E-N-%') AS invoices");
    console.log(`rolled back — test users left: ${left.rows[0].users} | test invoices left: ${left.rows[0].invoices}`);
    await client.end();
  }
  console.log(failed === 0 ? "NATIVE COINS PASSED" : `${failed} CHECK(S) FAILED`);
}
main()
  .catch((e) => {
    failed++;
    console.log("ERR", e instanceof Error ? (e.stack || e.message).slice(0, 900) : e);
  })
  .finally(() => process.stdout.write("", () => process.exit(failed === 0 ? 0 : 1)));
