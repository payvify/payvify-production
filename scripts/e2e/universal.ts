// Universal checkout end to end: invoices that leave the network and coin to the
// customer, through the application's real code and routes, inside one database
// transaction that is rolled back.
//
// Accounts, stores, invoices and the fee ledger are TEMPORARY copies (see
// _tx.ts): private to this connection, they shadow the real tables, so no live
// row is written or locked; the universal-checkout columns are added to the
// copy of invoices. Telegram and email calls are answered locally (see
// _no-telegram.ts). Chain reads (router fee, block numbers, prices) are real,
// through public endpoints that never update rpc_endpoints.
//
// What is on offer is derived from the configuration and the store's
// addresses, not fixed numbers: a coin the operator pauses changes it.
import "./_no-telegram";
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { Wallet } from "ethers";
import { Keypair } from "@solana/web3.js";
import { ACCOUNT_TABLES, insertRow, openTestTransaction, testStoreFrom, testUserFrom } from "./_tx";

let failed = 0;
function check(ok: boolean, label: string, detail?: unknown) {
  console.log(`${ok ? "   ok " : "   FAIL"} ${label}${!ok && detail !== undefined ? `  -> ${JSON.stringify(detail).slice(0, 300)}` : ""}`);
  if (!ok) failed++;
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
// A stalled public endpoint must not keep the transaction open: on timeout the
// process exits and the database rolls the transaction back.
setTimeout(() => {
  console.log("TIMEOUT: stopping; the database rolls the transaction back.");
  process.exit(1);
}, 300_000).unref();

async function main() {
  // Already applied to the live table (2026-11-29); every statement is idempotent on the copy,
  // where it is replayed before the transaction becomes read-only.
  const tx = await openTestTransaction({
    shadow: ACCOUNT_TABLES,
    tempDdl: [between(readFileSync("src/lib/db.ts", "utf8"), "const UNIVERSAL_CHECKOUT_DDL = `", "`;")],
  });
  const client = tx.client;

  try {
    const db = await import("../../src/lib/db");
    const inv = await import("../../src/lib/invoices");
    const settlement = await import("../../src/lib/invoice-settlement");
    const verification = await import("../../src/lib/invoice-verification");
    const route = await import("../../src/app/api/v1/invoices/[invoice_id]/route");
    const verifyRoute = await import("../../src/app/api/verify-payment/route");
    const runtimeConfig = await import("../../src/lib/runtime-config");
    const { candidateRails } = await import("../../src/lib/invoice-rail");
    const runtime = await runtimeConfig.getRuntimeConfig({ bypassCache: true });

    // ---------- a store with a payout address on six of the nine networks ----------
    const tag = Date.now().toString(36);
    // Column templates from the live tables; every personal or secret field is replaced.
    const tmplUser = await db.queryOne<any>("SELECT * FROM public.users ORDER BY created_at ASC LIMIT 1");
    const tmplStore = await db.queryOne<any>("SELECT * FROM public.merchants ORDER BY created_at ASC LIMIT 1");
    const evm = Wallet.createRandom().address;
    const sol = (await Keypair.generate()).publicKey.toBase58();
    const btc = "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4";
    const user = testUserFrom(tmplUser, { id: `usr_e2e_${tag}`, username: `e2e_univ_${tag}` });
    // Litecoin, Dogecoin and TRON are left without an address on purpose.
    const store = testStoreFrom(tmplStore, {
      id: `mrc_e2e_${tag}`, user_id: user.id, name: "E2E Universal Store", api_key_hash: `e2e_${tag}`,
      wallet_base: evm, wallet_polygon: evm, wallet_arbitrum: evm, wallet_bsc: evm, wallet_base_sepolia: evm,
      solana_payout_address: sol, bitcoin_payout_address: btc,
    });
    for (const [table, row] of [["users", user], ["merchants", store]] as const) {
      const ins = insertRow(table, row);
      await db.execute(ins.text, ins.values);
    }
    const merchant = (await db.queryOne<any>("SELECT * FROM merchants WHERE id = $1", [store.id]))!;
    // What a customer can be offered: pairs whose network and coin are on, on a network the store has an address for.
    const payoutFor: Record<string, string> = { base: evm, polygon: evm, arbitrum: evm, bsc: evm, solana: sol, bitcoin: btc, litecoin: "", dogecoin: "", tron: "" };
    const offerable = (filters: { network?: string; currency?: string }) =>
      candidateRails(filters).filter((r) => runtimeConfig.isRailEnabledInConfig(runtime, r.network, r.currency) && Boolean(payoutFor[r.network]));
    const allOffered = offerable({}).length;

    let n = 0;
    const create = (input: Record<string, unknown>) =>
      inv.createInvoiceForMerchant(merchant, { order_id: `E2E-U-${++n}`, amount: 25, ...input } as any);
    const load = (id: string) => db.queryOne<any>("SELECT * FROM invoices WHERE id = $1", [id]);
    const ctx = (id: string) => ({ params: Promise.resolve({ invoice_id: id }) });
    const post = async (id: string, body: unknown) => {
      const res = await route.POST(new Request(`https://payvify.io/api/v1/invoices/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), ctx(id));
      const data = await res.json();
      await drain();
      return { status: res.status, data };
    };
    const get = async (id: string) => {
      const res = await route.GET(new Request(`https://payvify.io/api/v1/invoices/${id}`), ctx(id));
      return { status: res.status, data: await res.json() };
    };
    const hex64 = () => randomBytes(32).toString("hex");

    console.log("[an invoice that leaves the network and coin to the customer]");
    const c1 = await create({});
    await drain();
    const p1: any = c1.responsePayload;
    check(p1.checkout_mode === "customer_selects_rail" && p1.payment_instructions === null, "it is created without payment instructions");
    check(p1.customer_choice.offered.length === allOffered && !p1.customer_choice.offered.some((r: any) => r.network === "base_sepolia"), `${allOffered} network and coin pairs are on offer (every enabled pair the store has an address for), no testnet`, p1.customer_choice.offered.length);
    let row = await load(p1.invoice_id);
    check(row.network === null && row.currency === null && Number(row.customer_rail) === 1, "network and coin stay empty in the database");
    check(Number(row.base_amount) === 25 && Number(row.requested_amount) === 25 && row.amount_currency === "USD" && row.pay_amount === "0.00", "the amount is kept, nothing is priced yet");
    check(settlement.getInvoiceVerificationWindow(row) === "closed", "there is no payment to look for");
    check((await verification.verifyAndSettleInvoice(row)).status === "pending", "the verifier leaves it alone");
    const sweepSql = readFileSync("src/lib/invoice-verification.ts", "utf8").split(String.fromCharCode(13)).join("");
    const sweepWhere = between(sweepSql, "`SELECT * FROM invoices\n     WHERE", "ORDER BY");
    const swept = await db.query<any>(`SELECT id FROM invoices WHERE ${sweepWhere} AND id = $2`, [new Date(Date.now() - 26 * 3600_000).toISOString(), row.id]);
    check(swept.length === 0 && sweepWhere.includes("network IS NOT NULL"), "the background sweep does not pick it up");
    let g = await get(row.id);
    check(g.status === 200 && g.data.network === null && g.data.checkout_mode === "customer_selects_rail" && g.data.rail_selected === false, "the status endpoint shows network: null");
    let r = await post(row.id, { action: "submit_tx", tx_hash: "0x" + hex64() });
    check(r.status === 400 && r.data.code === "RAIL_NOT_SELECTED", "a transaction cannot be submitted before the choice", r);
    const vres = await verifyRoute.POST(new Request("https://payvify.io/api/verify-payment", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ invoice_id: row.id, network: "base", tx_hash: "0x" + hex64() }) }));
    const vdata = await vres.json();
    check(vres.status === 400 && vdata.code === "RAIL_NOT_SELECTED", "verify-payment refuses it too", vdata);

    console.log("[what the customer is offered]");
    const options = await inv.listCustomerRailOptions(row);
    const opt = (net: string, cur: string) => options.find((o) => o.network === net && o.currency === cur);
    console.log("        " + options.map((o) => `${o.network}/${o.currency}=${o.available ? (o.pay_amount ?? "open") + (o.pay_amount_exact ? "" : "~") : "x:" + o.reason}`).join("  "));
    check(options.length === allOffered, `every enabled pair on a network the store has an address for (${allOffered})`, options.length);
    check(opt("base", "USDC")?.available === true && opt("base", "USDC")?.pay_amount === "25.00" && opt("base", "USDC")?.pay_amount_exact === true, "Base USDC: send exactly 25.00");
    check(opt("solana", "USDT")?.pay_amount === "25.00" && opt("solana", "USDT")?.token_standard === "SPL token", "Solana USDT: 25.00, SPL token");
    check(Boolean(opt("base", "EURC")?.pay_amount) && opt("base", "EURC")?.pay_amount !== "25.00", "Base EURC: priced in euros");
    check(opt("bitcoin", "BTC")?.pay_amount_exact === false && opt("bitcoin", "BTC")?.gas_symbol === "BTC", "Bitcoin: an estimate at the current price");

    console.log("[the customer chooses Base USDC]");
    r = await post(row.id, { action: "select_rail", network: "base", currency: "USDC" });
    row = await load(row.id);
    check(r.status === 200 && row.network === "base" && row.currency === "USDC", "the choice is stored", r.data);
    check(row.settlement_mode === "router_split" && String(row.router_address).toLowerCase() === runtime.routers.base.toLowerCase(), "it is paid through the Base router");
    check(row.pay_amount === "25.00" && Number(row.fee_percent) > 0 && String(row.merchant_wallet).toLowerCase() === evm.toLowerCase(), "priced like a fixed Base USDC invoice", { pay: row.pay_amount, fee: row.fee_percent, wallet: row.merchant_wallet });
    check(Boolean(row.created_block) && Date.parse(row.expires_at) > Date.now() + (runtime.invoiceExpiryMinutes - 1) * 60_000, "a full payment window from the choice");
    g = await get(row.id);
    check(g.data.network === "base" && g.data.customer_rail === true && g.data.rail_selected === true && g.data.checkout_mode === "customer_selects_rail", "the status endpoint shows the choice");

    console.log("[changing the choice]");
    r = await post(row.id, { action: "select_rail", network: "solana", currency: "USDT" });
    row = await load(row.id);
    check(r.status === 200 && row.network === "solana" && row.currency === "USDT" && row.merchant_wallet === sol && row.pay_amount === "25.00", "switching to Solana USDT re-prices it", r.data);
    r = await post(row.id, { action: "reset_rail" });
    row = await load(row.id);
    check(r.status === 200 && row.network === null && row.pay_amount === "0.00" && Number(row.base_amount) === 25, "going back to the choice clears the network, keeps the amount");

    console.log("[Bitcoin: paid directly, the fee goes on the balance]");
    r = await post(row.id, { action: "select_rail", network: "bitcoin", currency: "BTC" });
    row = await load(row.id);
    if (r.status === 503) {
      console.log(`        price feed unavailable right now (${r.data.code}); Bitcoin steps skipped`);
    } else {
      check(r.status === 200 && row.network === "bitcoin" && row.settlement_mode === "direct_p2p" && BigInt(row.pay_amount_units) > 0n, "priced in BTC, paid straight to the store", r.data);
      const s = await settlement.settleInvoiceAsPaid({ invoice: row, txHash: hex64(), payerWallet: null, confirmations: 1, metadataJson: null });
      await drain();
      check(s.outcome === "settled" && s.invoice.status === "paid", "it settles like any Bitcoin invoice");
      const owed = await db.query<any>("SELECT amount_usd::text AS a FROM fee_ledger WHERE invoice_id = $1 AND kind = 'accrual'", [row.id]);
      const expectedOwed = (25 * runtime.effectiveFeePercent) / 100;
      check(
        expectedOwed > 0 ? owed.length === 1 && Math.abs(Number(owed[0].a) - expectedOwed) < 1e-6 : owed.length === 0,
        `and its ${runtime.effectiveFeePercent}% is recorded as owed ($${expectedOwed})`,
        owed
      );
      r = await post(row.id, { action: "reset_rail" });
      check(r.status === 400, "a paid invoice cannot change its network");
    }

    console.log("[a payment counts only on the network it was checked on]");
    const c2 = await create({});
    const id2 = (c2.responsePayload as any).invoice_id;
    await post(id2, { action: "select_rail", network: "base", currency: "USDC" });
    const row2 = await load(id2);
    const wrong = await settlement.settleInvoiceAsPaid({ invoice: { ...row2, network: "polygon" }, txHash: "0x" + hex64(), payerWallet: null, confirmations: 3, metadataJson: null });
    check(wrong.outcome === "already_paid" && (await load(id2)).status === "pending", "a result for another network changes nothing");
    const right = await settlement.settleInvoiceAsPaid({ invoice: row2, txHash: "0x" + hex64(), payerWallet: null, confirmations: 3, metadataJson: null });
    await drain();
    const owed2 = await db.query<any>("SELECT 1 FROM fee_ledger WHERE invoice_id = $1", [id2]);
    check(right.outcome === "settled" && owed2.length === 0, "the right one settles, with the fee taken on-chain (nothing owed)");

    console.log("[a transaction ends the choice]");
    const c3 = await create({});
    const id3 = (c3.responsePayload as any).invoice_id;
    await post(id3, { action: "select_rail", network: "base", currency: "USDC" });
    await db.execute("UPDATE invoices SET tx_hash = $1, status = 'confirming' WHERE id = $2", ["0x" + hex64(), id3]);
    check((await post(id3, { action: "select_rail", network: "polygon", currency: "USDC" })).status === 400, "no other network once a transaction is in");
    check((await post(id3, { action: "reset_rail" })).status === 400, "and no going back to the choice");

    console.log("[limits the merchant sets]");
    const c4 = await create({ currency: "USDC" });
    const p4: any = c4.responsePayload;
    const usdcNetworks = offerable({ currency: "USDC" }).length;
    check(p4.customer_choice.currency === "USDC" && p4.customer_choice.offered.length === usdcNetworks, `USDC on any network: ${usdcNetworks} networks`, p4.customer_choice.offered.length);
    check((await post(p4.invoice_id, { action: "select_rail", network: "base", currency: "USDT" })).status === 400, "another coin is refused");
    check((await post(p4.invoice_id, { action: "select_rail", network: "polygon", currency: "USDC" })).status === 200, "USDC on Polygon is accepted");
    const c5 = await create({ network: "solana" });
    const solanaCoins = offerable({ network: "solana" }).length;
    check((c5.responsePayload as any).customer_choice.offered.length === solanaCoins, `any coin on Solana: ${solanaCoins} coins`, (c5.responsePayload as any).customer_choice.offered.length);

    console.log("[an amount stated in euros]");
    const c6 = await create({ amount: 20, amount_currency: "EUR" });
    const p6: any = c6.responsePayload;
    check(p6.amount_currency === "EUR" && p6.requested_amount === 20 && p6.base_amount > 20, "stored as EUR 20.00, with its dollar value");
    r = await post(p6.invoice_id, { action: "select_rail", network: "solana", currency: "EURC" });
    check(r.status === 200 && (await load(p6.invoice_id)).pay_amount === "20.00", "paid in EURC: exactly 20.00", r.data);
    r = await post(p6.invoice_id, { action: "select_rail", network: "base", currency: "USDC" });
    const row6 = await load(p6.invoice_id);
    check(r.status === 200 && Math.abs(Number(row6.pay_amount) - Number(row6.base_amount)) < 0.011 && Number(row6.pay_amount) > 20, "paid in USDC: the dollar value at today's rate", { pay: row6.pay_amount, base: row6.base_amount });

    console.log("[an open amount]");
    const c7 = await create({ amount: 0, allow_open_amount: true });
    const id7 = (c7.responsePayload as any).invoice_id;
    check((await post(id7, { action: "set_open_amount", amount: 30 })).status === 400, "the amount waits for the network");
    await post(id7, { action: "select_rail", network: "base", currency: "USDC" });
    let row7 = await load(id7);
    check(row7.network === "base" && Number(row7.allow_open_amount) === 1 && row7.pay_amount === "0.00", "the network is set, the amount still open");
    r = await post(id7, { action: "set_open_amount", amount: 30 });
    row7 = await load(id7);
    check(r.status === 200 && row7.pay_amount === "30.00" && Number(row7.allow_open_amount) === 0, "then the customer's amount is locked as usual", r.data);

    console.log("[fee balance at its limit]");
    await db.execute("INSERT INTO fee_ledger (id, user_id, merchant_id, kind, amount_usd, invoice_id, network, note, created_at) VALUES ($1, $2, $3, 'accrual', 6, NULL, 'bitcoin', 'e2e', $4)", [`fl_e2e_${tag}`, user.id, store.id, new Date().toISOString()]);
    const c8 = await create({});
    const opts8 = await inv.listCustomerRailOptions((await load((c8.responsePayload as any).invoice_id))!);
    const btc8 = opts8.find((o) => o.network === "bitcoin");
    const base8 = opts8.find((o) => o.network === "base" && o.currency === "USDC");
    check(btc8?.available === false && btc8.reason === "Not available at the moment" && base8?.available === true, "Bitcoin is not offered, the router networks are");
    r = await post((c8.responsePayload as any).invoice_id, { action: "select_rail", network: "bitcoin", currency: "BTC" });
    check(r.status === 400 && /fee balance/i.test(r.data.error || ""), "and choosing it is refused", r.data);

    console.log("[expired before a choice]");
    const c9 = await create({});
    const id9 = (c9.responsePayload as any).invoice_id;
    await db.execute("UPDATE invoices SET expires_at = $1 WHERE id = $2", [new Date(Date.now() - 60_000).toISOString(), id9]);
    await db.expireOverdueInvoices();
    await drain();
    check((await load(id9)).status === "expired", "it expires like any invoice");
    check((await post(id9, { action: "select_rail", network: "base", currency: "USDC" })).status === 400, "and can no longer be chosen");

    console.log("[fixed invoices are unchanged]");
    const c10 = await create({ network: "base", currency: "USDC" });
    const p10: any = c10.responsePayload;
    check(p10.checkout_mode === "fixed" && p10.payment_instructions?.network === "base" && p10.payment_instructions?.pay_amount === "25.00", "network and coin given: a fixed invoice, as before");
    check(Number((await load(p10.invoice_id)).customer_rail) === 0, "not marked as the customer's choice");
    check((await post(p10.invoice_id, { action: "select_rail", network: "polygon", currency: "USDC" })).status === 400, "its network cannot be changed by the customer");
    g = await get(p10.invoice_id);
    check(g.data.checkout_mode === "fixed" && g.data.customer_rail === false, "the status endpoint says so");
    let testnetRefused = false;
    try { await create({ network: "base_sepolia" }); } catch (err) { testnetRefused = /mainnet/.test(String((err as Error).message)); }
    check(testnetRefused, "a testnet is never offered to customers");
  } finally {
    await drain();
    await tx.rollback();
    const after = await client.query(
      `SELECT (SELECT COUNT(*)::int FROM invoices WHERE order_id LIKE 'E2E-U-%') AS invoices,
              (SELECT COUNT(*)::int FROM users WHERE username LIKE 'e2e\\_univ\\_%') AS users,
              (SELECT is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'invoices' AND column_name = 'network') AS network_nullable,
              (SELECT COUNT(*)::int FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'invoices' AND column_name = 'customer_rail') AS new_columns`
    );
    const a = after.rows[0];
    console.log(`rolled back — test invoices left: ${a.invoices} | test users left: ${a.users} | live table has the universal-checkout columns (migration applied 2026-11-29): ${a.network_nullable === "YES" && a.new_columns === 1}`);
    await client.end();
  }
  console.log(failed === 0 ? "UNIVERSAL CHECKOUT PASSED" : `${failed} CHECK(S) FAILED`);
}
main()
  .catch((e) => {
    failed++;
    console.log("ERR", e instanceof Error ? (e.stack || e.message).slice(0, 900) : e);
  })
  .finally(() => process.stdout.write("", () => process.exit(failed === 0 ? 0 : 1)));
