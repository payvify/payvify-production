// TRON (USDT and TRX), Litecoin and Dogecoin end to end, against real mainnet
// transactions read from the free public APIs the gateway uses, inside one
// database transaction that is rolled back.
//
// For each chain a recent real transfer is picked from the chain itself; a test
// store is given that transfer's recipient as its payout address, and an
// invoice is set to that transfer's amount and to a time before it. The
// verifier must then find and settle it exactly as it would a customer's
// payment. The invoices and stores live in temporary tables (which shadow the
// real ones), so nothing real is touched and nothing is left behind.
import "./_no-telegram";
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { Client } from "pg";
import { readFileSync } from "fs";
import { Wallet } from "ethers";

let failed = 0;
function check(ok: boolean, label: string, extra?: unknown) {
  console.log(`${ok ? "   ok " : "   FAIL"} ${label}`);
  if (!ok) {
    failed++;
    if (extra !== undefined) console.log("        ", JSON.stringify(extra).slice(0, 400));
  }
}
function between(source: string, start: string, end: string): string {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  if (a < 0 || b < 0) throw new Error("marker not found: " + start.slice(0, 40));
  return source.slice(a + start.length, b);
}
const deferred = new Set<Promise<void>>();
(globalThis as any).__payvifyDeferredTasks = deferred;
async function drain() {
  for (let i = 0; i < 100 && deferred.size > 0; i++) await Promise.allSettled([...deferred]);
}

async function getJson(url: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${url} HTTP ${res.status}`);
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function main() {
  const { tronAddressFromHex, isValidLitecoinAddress } = await import("../../src/lib/address-validation");

  // ---------------------------------------------------------- live samples
  console.log("live samples from mainnet");
  const rpc = (method: string, params: unknown[]) =>
    getJson("https://tron-evm-rpc.publicnode.com", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }).then((j) => j.result);
  const head = Number(BigInt(await rpc("eth_blockNumber", [])));
  const at = `0x${(head - 60).toString(16)}`;
  const logs: any[] = await rpc("eth_getLogs", [
    {
      fromBlock: at,
      toBlock: at,
      address: "0xa614f803b6fd780986a42c78ec9c7f77e6ded13c",
      topics: ["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"],
    },
  ]);
  const usdtLog = logs.find((l) => BigInt(l.data) >= 1_000_000n && BigInt(l.data) <= 100_000_000_000n);
  if (!usdtLog) throw new Error("no USDT transfer in the sampled TRON block");
  const tronSample = {
    txid: String(usdtLog.transactionHash).replace(/^0x/, ""),
    to: tronAddressFromHex(String(usdtLog.topics[2]).slice(-40)) as string,
    from: tronAddressFromHex(String(usdtLog.topics[1]).slice(-40)) as string,
    amount: BigInt(usdtLog.data),
    time: Number(BigInt(usdtLog.blockTimestamp)),
  };
  console.log(`   TRON USDT ${Number(tronSample.amount) / 1e6} to ${tronSample.to} (block ${head - 60})`);

  const ltcTip = Number(await getJson("https://litecoinspace.org/api/blocks/tip/height"));
  const ltcHash = String(await getJson(`https://litecoinspace.org/api/block-height/${ltcTip - 3}`)).trim();
  const ltcTxs: any[] = await getJson(`https://litecoinspace.org/api/block/${ltcHash}/txs`);
  let ltcSample: { txid: string; to: string; amount: bigint; time: number } | null = null;
  for (const tx of ltcTxs.slice(1)) {
    const out = (tx.vout || []).find((o: any) => o.scriptpubkey_address && isValidLitecoinAddress(o.scriptpubkey_address) && o.value > 10000);
    if (!out) continue;
    const total = (tx.vout as any[]).filter((o) => o.scriptpubkey_address === out.scriptpubkey_address).reduce((s, o) => s + BigInt(o.value), 0n);
    ltcSample = { txid: tx.txid, to: out.scriptpubkey_address, amount: total, time: tx.status.block_time };
    break;
  }
  if (!ltcSample) throw new Error("no usable Litecoin transaction in the sampled block");
  console.log(`   LTC ${Number(ltcSample.amount) / 1e8} to ${ltcSample.to} (block ${ltcTip - 3})`);

  const dogeAddr = "D8ZEVbgf4yPs3MK8dMJJ7PpSyBKsbd66TX";
  const dogeList = await getJson(`https://dogechain.com/api/v3/address/${dogeAddr}?page=1`);
  const dogeEntry = (dogeList?.data?.transactions || []).find((t: any) => Number(t.value_received) > 0 && t.block);
  if (!dogeEntry) throw new Error("no confirmed incoming Dogecoin transaction for the sample address");
  const dogeTx = (await getJson(`https://dogechain.com/api/v3/tx/${dogeEntry.hash}`)).data.transaction;
  const { decimalCoinToUnits } = await import("../../src/lib/bitcoin-verifier");
  const dogeAmount = (dogeTx.outputs as any[]).filter((o) => o.address === dogeAddr).reduce((s, o) => s + decimalCoinToUnits(o.value), 0n);
  const dogeSample = { txid: String(dogeTx.hash), to: dogeAddr, amount: dogeAmount, time: Number(dogeTx.time) };
  console.log(`   DOGE ${Number(dogeSample.amount) / 1e8} to ${dogeSample.to} (${dogeTx.confirmations} confirmations)`);

  // ---------------------------------------------------------- database
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  await client.query("BEGIN");
  await client.query("SET LOCAL statement_timeout = '60s'");
  await client.query("SET LOCAL lock_timeout = '3s'");
  await client.query("CREATE TEMP TABLE invoices (LIKE public.invoices INCLUDING ALL)");
  await client.query("CREATE TEMP TABLE merchants (LIKE public.merchants INCLUDING ALL)");
  await client.query(between(readFileSync("src/lib/db.ts", "utf8"), "const ALT_CHAIN_PAYOUTS_DDL = `", "`;"));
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

  try {
    const db = await import("../../src/lib/db");
    const inv = await import("../../src/lib/invoices");
    const verification = await import("../../src/lib/invoice-verification");
    const methods = await import("../../src/lib/payment-methods");
    const route = await import("../../src/app/api/v1/invoices/[invoice_id]/route");
    const runtime = await (await import("../../src/lib/runtime-config")).getRuntimeConfig({ bypassCache: true });

    console.log("store and payment methods");
    check(runtime.chainEnabled.tron && runtime.chainEnabled.litecoin && runtime.chainEnabled.dogecoin, "the new networks are on by default");
    const tag = Date.now().toString(36);
    const tmplStore = await db.queryOne<any>("SELECT * FROM public.merchants ORDER BY created_at ASC LIMIT 1");
    const evm = Wallet.createRandom().address;
    const store = {
      ...tmplStore,
      id: `mrc_e2e_alt_${tag}`,
      name: "E2E Alt Chains Store",
      api_key_hash: `e2e_alt_${tag}`,
      callback_url: null,
      default_settlement_mode: "auto",
      allow_direct_settlement: 0,
      wallet_base: evm,
      wallet_polygon: evm,
      wallet_arbitrum: evm,
      wallet_bsc: evm,
      wallet_base_sepolia: evm,
      solana_payout_address: "",
      bitcoin_payout_address: "",
      litecoin_payout_address: ltcSample.to,
      dogecoin_payout_address: dogeSample.to,
      tron_payout_address: tronSample.to,
    };
    const cols = Object.keys(store);
    await db.execute(`INSERT INTO merchants (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")})`, cols.map((k) => (store as any)[k]));
    const merchant = (await db.queryOne<any>("SELECT * FROM merchants WHERE id = $1", [store.id]))!;
    const listed = await methods.describeStorePaymentMethods(merchant);
    const pick = (network: string, currency: string) => listed.find((m) => m.network === network && m.currency === currency);
    check(
      ["tron:USDT", "tron:TRX", "litecoin:LTC", "dogecoin:DOGE"].every((k) => pick(k.split(":")[0], k.split(":")[1])?.status === "active"),
      "USDT and TRX on TRON, LTC and DOGE are active payment methods"
    );
    check(pick("tron", "USDT")?.token_standard === "TRC-20", "USDT on TRON is labelled TRC-20");
    if (runtime.effectiveFeePercent > 0) {
      check(pick("tron", "USDT")?.fee === "fee_balance", "their fee goes on the fee balance");
    }

    let n = 0;
    const load = (id: string) => db.queryOne<any>("SELECT * FROM invoices WHERE id = $1", [id]);
    /** Creates an invoice and returns its stored row. */
    const create = async (input: Record<string, unknown>) => {
      const created: any = await inv.createInvoiceForMerchant(merchant, { order_id: `E2E-ALT-${++n}`, amount: 25, ...input } as any);
      const id = created?.responsePayload?.invoice_id ?? created?.invoice_id;
      return (await load(id))!;
    };
    const ctx = (id: string) => ({ params: Promise.resolve({ invoice_id: id }) });
    const submit = async (id: string, tx_hash: string) => {
      const res = await route.POST(
        new Request(`https://payvify.io/api/v1/invoices/${id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "submit_tx", tx_hash }),
        }),
        ctx(id)
      );
      return { status: res.status, data: await res.json() };
    };
    /** Sets the invoice to the sampled transfer: its amount and a time before it. */
    const alignTo = async (id: string, units: bigint, txTimeSeconds: number) => {
      const created = new Date((txTimeSeconds - 600) * 1000).toISOString();
      const expires = new Date(Date.now() + 30 * 60_000).toISOString();
      await db.execute("UPDATE invoices SET pay_amount_units = $1, created_at = $2, expires_at = $3 WHERE id = $4", [units.toString(), created, expires, id]);
    };
    const verify = async (id: string) => {
      const row = await load(id);
      const out = await verification.verifyAndSettleInvoice(row);
      await drain();
      return out;
    };

    // ------------------------------------------------------------ TRON USDT
    console.log("TRON USDT (TRC-20)");
    const t1 = await create({ network: "tron", currency: "USDT" });
    check(t1.token_address === "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t", "the invoice names the USDT TRC-20 contract");
    check(t1.merchant_wallet === tronSample.to, "it pays the store's TRON address");
    check(t1.settlement_mode === "direct_p2p" && Number(t1.fee_percent) === 0, "direct transfer, no fee taken in the payment");
    check(/^25\.\d{4}$/.test(String(t1.pay_amount)) && t1.pay_amount !== "25.0000", `a unique amount is asked (${t1.pay_amount} USDT)`);
    await alignTo(t1.id, tronSample.amount, tronSample.time);
    const s1 = await verify(t1.id);
    check(s1.status === "paid" && s1.tx_hash === tronSample.txid, "found without a hash: the exact amount to the address, once final", { status: s1.status, tx: s1.tx_hash });
    check(s1.payer_wallet === tronSample.from, "the sender is recorded");
    const owed = await db.queryOne<any>("SELECT * FROM fee_ledger WHERE invoice_id = $1", [t1.id]);
    if (runtime.effectiveFeePercent > 0) check(Boolean(owed), "the platform fee is recorded on the store's fee balance");

    const t2 = await create({ network: "tron", currency: "USDT" });
    await alignTo(t2.id, tronSample.amount, tronSample.time);
    const sub2 = await submit(t2.id, `0x${tronSample.txid.toUpperCase()}`);
    check(sub2.status < 300, "a hash with 0x and upper case is accepted for checking", sub2);
    const s2 = await verify(t2.id);
    check(s2.status !== "paid" && !s2.tx_hash, "the same transfer cannot pay a second invoice (hint released)", { status: s2.status, tx: s2.tx_hash });

    const t3 = await create({ network: "tron", currency: "USDT" });
    await alignTo(t3.id, tronSample.amount, tronSample.time + 1200);
    await submit(t3.id, tronSample.txid);
    const s3 = await verify(t3.id);
    check(s3.status !== "paid", "a transfer made before the invoice does not pay it");

    const t4 = await create({ network: "tron", currency: "USDT" });
    await alignTo(t4.id, 1_000_000n, Math.floor(Date.now() / 1000));
    const sub4 = await submit(t4.id, "ab".repeat(32));
    const s4 = await verify(t4.id);
    // A submitted hash puts the invoice in "confirming" while it is checked, as on
    // every chain; it stays unverified (and still expires) until the transaction
    // is final and pays it.
    check(
      s4.status !== "paid" && !s4.tx_verified_at,
      "an unknown or not yet final transaction is never counted (the invoice still expires)",
      { status: s4.status, verified: s4.tx_verified_at, submit: sub4.status }
    );

    // -------------------------------------------------------------- Litecoin
    console.log("Litecoin");
    const l1 = await create({ network: "litecoin", currency: "LTC" });
    check(l1.token_address === "native_ltc" && /^\d+\.\d+$/.test(String(l1.pay_amount)), `priced in LTC at the live rate (${l1.pay_amount} LTC)`);
    await alignTo(l1.id, ltcSample.amount, ltcSample.time);
    const sl = await verify(l1.id);
    check(sl.status === "paid" && sl.tx_hash === ltcSample.txid, "found by its exact amount to the address, with 2+ confirmations", { status: sl.status, conf: sl.confirmations });

    // -------------------------------------------------------------- Dogecoin
    console.log("Dogecoin");
    const d1 = await create({ network: "dogecoin", currency: "DOGE" });
    check(d1.token_address === "native_doge", `priced in DOGE at the live rate (${d1.pay_amount} DOGE)`);
    await alignTo(d1.id, dogeSample.amount, dogeSample.time);
    await submit(d1.id, dogeSample.txid);
    const sd = await verify(d1.id);
    check(sd.status === "paid" && sd.tx_hash === dogeSample.txid, "a submitted Dogecoin TXID settles it", { status: sd.status, conf: sd.confirmations });

    // ------------------------------------------------------ refused addresses
    console.log("payout address checks");
    await db.execute("UPDATE merchants SET litecoin_payout_address = $1 WHERE id = $2", ["3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy", store.id]);
    const bad = (await db.queryOne<any>("SELECT * FROM merchants WHERE id = $1", [store.id]))!;
    let refused = false;
    try {
      await inv.createInvoiceForMerchant(bad, { order_id: "E2E-ALT-BAD", amount: 25, network: "litecoin", currency: "LTC" } as any);
    } catch (err) {
      refused = /Litecoin payout address/.test(String((err as Error).message));
    }
    check(refused, "a Bitcoin address in the Litecoin field is refused before any invoice is made");
  } finally {
    await drain();
    await client.query("ROLLBACK");
    const left = await client.query(
      `SELECT (SELECT COUNT(*)::int FROM invoices WHERE order_id LIKE 'E2E-ALT-%') AS invoices,
              (SELECT COUNT(*)::int FROM merchants WHERE id LIKE 'mrc\\_e2e\\_alt\\_%') AS stores,
              (SELECT COUNT(*)::int FROM fee_ledger WHERE invoice_id LIKE 'inv%' AND created_at > now()::text AND false) AS ledger`
    );
    console.log(`rolled back — test invoices left: ${left.rows[0].invoices} | test stores left: ${left.rows[0].stores}`);
    await client.end();
  }
  console.log(failed === 0 ? "ALT CHAINS PASSED" : `${failed} CHECK(S) FAILED`);
}
main()
  .catch((e) => {
    failed++;
    console.log("ERR", e instanceof Error ? (e.stack || e.message).slice(0, 900) : e);
  })
  .finally(() => process.stdout.write("", () => process.exit(failed === 0 ? 0 : 1)));
