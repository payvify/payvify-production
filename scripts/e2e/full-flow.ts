// The whole payment flow through the application's real code, on the real
// database, inside ONE transaction that is rolled back at the end:
//   create invoice -> pay -> verify -> settle -> fee owed -> limit -> pay the fee.
// EVM payments happen on a local copy of Base. Bitcoin and hand-sent Solana
// payments use real, already-confirmed transactions from the public chains.
//
// Accounts, stores, invoices and the fee ledger are temporary copies (see
// _tx.ts), so no live row is written or locked. Fees are read from the router
// contract and the runtime configuration, not assumed to be 0.5%.
import "./_no-telegram";
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { ethers } from "ethers";
import { withTimeout } from "./_timeout";
import { encodeFunctionData, parseAbi } from "viem";
import { ACCOUNT_TABLES, insertRow, openTestTransaction, testStoreFrom, testUserFrom } from "./_tx";

const LOCAL = "http://127.0.0.1:8545";
let failed = 0;
function check(ok: boolean, label: string) {
  console.log(`${ok ? "   ok " : "   FAIL"} ${label}`);
  if (!ok) failed++;
}
const short = (v: string) => `${v.slice(0, 6)}…${v.slice(-4)}`;

// ---------- real transactions to stand in for payments that cannot be simulated ----------
async function esplora(path: string, asText = false): Promise<any> {
  let last = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    for (const base of ["https://mempool.space/api", "https://blockstream.info/api"]) {
      try {
        const r = await fetch(base + path, { signal: AbortSignal.timeout(20000) });
        if (!r.ok) { last = base + " HTTP " + r.status; continue; }
        return asText ? (await r.text()).trim() : await r.json();
      } catch (e) { last = e instanceof Error ? e.message : String(e); }
    }
  }
  throw new Error("Bitcoin indexers unreachable: " + last);
}
async function findRealBitcoinPayment() {
  const tip = Number(await esplora("/blocks/tip/height", true));
  const hash = await esplora("/block-height/" + (tip - 3), true);
  const txs = (await esplora("/block/" + hash + "/txs/25")) as any[];
  for (const tx of txs) {
    if (!tx.status?.confirmed) continue;
    if (!tx.vin.every((i: any) => i.prevout?.scriptpubkey_address)) continue;
    const out = tx.vout.find(
      (o: any) => /^bc1q[0-9a-z]{38}$/.test(o.scriptpubkey_address || "") && o.value >= 50_000 &&
        tx.vout.filter((x: any) => x.scriptpubkey_address === o.scriptpubkey_address).length === 1 &&
        !tx.vin.some((i: any) => i.prevout.scriptpubkey_address === o.scriptpubkey_address)
    );
    if (out) return { txid: tx.txid as string, address: out.scriptpubkey_address as string, sats: BigInt(out.value), time: Number(tx.status.block_time) };
  }
  throw new Error("no suitable Bitcoin transaction found");
}

const SOL_RPCS = [process.env.SOLANA_RPC_URL || "", "https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com"].filter(Boolean);
async function solRpc<T>(method: string, params: unknown[]): Promise<T> {
  let last = "";
  for (const url of SOL_RPCS) {
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(20000) });
      const j = (await r.json()) as any;
      if (j.error) { last = j.error.message; continue; }
      return j.result as T;
    } catch (e) { last = e instanceof Error ? e.message : String(e); }
  }
  throw new Error(`${method}: ${last.slice(0, 100)}`);
}
async function findRealSolanaUsdcPayment(usdcMint: string, avoid: string) {
  // Transactions that mention the USDC mint are USDC transfers; a busy wallet is the fallback source.
  const sigs: Array<{ signature: string; err: unknown }> = [];
  for (const source of [usdcMint, "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM"]) {
    try {
      sigs.push(...(await solRpc<Array<{ signature: string; err: unknown }>>("getSignaturesForAddress", [source, { limit: 30 }])));
    } catch {
      // try the next source
    }
  }
  for (const s of sigs) {
    if (s.err) continue;
    let tx: any = null;
    try {
      tx = await solRpc<any>("getTransaction", [s.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]);
    } catch {
      continue;
    }
    if (!tx || tx.meta?.err) continue;
    const logs: string[] = tx.meta.logMessages || [];
    if (logs.some((l) => l.includes("payvify:"))) continue;
    const pre = new Map<string, bigint>();
    for (const b of tx.meta.preTokenBalances || []) if (b.mint === usdcMint && b.owner) pre.set(b.owner, (pre.get(b.owner) || 0n) + BigInt(b.uiTokenAmount.amount));
    const post = new Map<string, bigint>();
    for (const b of tx.meta.postTokenBalances || []) if (b.mint === usdcMint && b.owner) post.set(b.owner, (post.get(b.owner) || 0n) + BigInt(b.uiTokenAmount.amount));
    for (const [owner, after] of post) {
      const delta = after - (pre.get(owner) || 0n);
      if (delta >= 1_000_000n && owner !== avoid && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(owner)) {
        return { signature: s.signature, owner, units: delta, time: Number(tx.blockTime) };
      }
    }
  }
  throw new Error("no suitable Solana USDC transfer found");
}

async function main() {
  const btc = await findRealBitcoinPayment();
  console.log(`real Bitcoin payment: ${short(btc.txid)} -> ${short(btc.address)} ${btc.sats} sats`);

  // ---------- one connection, one transaction, used for every query the app makes ----------
  // Telegram and email are answered locally by _no-telegram.ts. RPC pools for
  // this process: Base is the local copy; the others are public endpoints (no
  // database rows to update, so nothing in production is locked).
  const tx = await openTestTransaction({
    shadow: ACCOUNT_TABLES,
    rpc: { base: [LOCAL], bitcoin: ["https://mempool.space/api", "https://blockstream.info/api"], solana: SOL_RPCS },
  });
  const client = tx.client;

  try {
    const db = await import("../../src/lib/db");
    const constants = await import("../../src/lib/chain-constants");
    const invoices = await import("../../src/lib/invoices");
    const { verifyAndSettleInvoice } = await import("../../src/lib/invoice-verification");
    const ledger = await import("../../src/lib/fee-ledger-store");
    const { FeeBalanceDueError } = await import("../../src/lib/fee-ledger");
    const { getRuntimeConfig } = await import("../../src/lib/runtime-config");

    const runtime = await getRuntimeConfig();
    // The platform limit in force (the test account has no limit of its own).
    const limitUsd = runtime.feeBalanceLimitUsd;
    const baseCfg = await invoices.getPlatformChainConfig("base");
    const solCfg = await invoices.getPlatformChainConfig("solana");
    // The platform fee owed on a payment that could not carry it, and the
    // router's own fee (held by the contract on the chain copy).
    const fee = runtime.effectiveFeePercent;
    const routerFeeBps = BigInt(Math.round(baseCfg.feePercent * 100));
    if (fee <= 0) throw new Error("the platform fee is 0 (zero-fee promotion?): the fee balance steps of this flow cannot run");
    // A Bitcoin payment large enough that its fee alone passes the balance limit.
    const btcUsd = Math.ceil((limitUsd + 1) / (fee / 100));
    const btcOwed = Math.round(btcUsd * fee * 10_000) / 1_000_000;
    const usdcSol = (constants.ALL_SUPPORTED_NETWORKS as any).solana.assets.USDC.address as string;
    const sol = await findRealSolanaUsdcPayment(usdcSol, solCfg.treasuryWallet);
    console.log(`real Solana payment: ${short(sol.signature)} -> ${short(sol.owner)} ${sol.units} USDC units`);

    // ---------- a merchant that is not the platform ----------
    const tag = Date.now().toString(36);
    // Column templates from the live tables; every personal or secret field is replaced.
    const tmplUser = await db.queryOne<any>("SELECT * FROM public.users ORDER BY created_at ASC LIMIT 1");
    const tmplStore = await db.queryOne<any>("SELECT * FROM public.merchants ORDER BY created_at ASC LIMIT 1");
    const merchantEvm = ethers.Wallet.createRandom().address.toLowerCase();
    const user = testUserFrom(tmplUser, { id: `usr_e2e_${tag}`, username: `e2e_${tag}` });
    const store = testStoreFrom(tmplStore, { id: `mrc_e2e_${tag}`, user_id: user.id, name: "E2E Test Store", api_key_hash: `e2e_${tag}`,
      wallet_base: merchantEvm, wallet_polygon: merchantEvm, wallet_arbitrum: merchantEvm, wallet_bsc: merchantEvm, wallet_base_sepolia: merchantEvm,
      solana_payout_address: sol.owner, bitcoin_payout_address: btc.address });
    for (const [table, row] of [["users", user], ["merchants", store]] as const) {
      const ins = insertRow(table, row);
      await db.execute(ins.text, ins.values);
    }
    const merchant = (await db.queryOne<any>("SELECT * FROM merchants WHERE id = $1", [store.id]))!;
    const reload = (id: string) => db.queryOne<any>("SELECT * FROM invoices WHERE id = $1", [id]);
    const ledgerRows = (id: string) => db.query<any>("SELECT kind, amount_usd::text AS amount FROM fee_ledger WHERE invoice_id = $1", [id]);

    // ---------- helpers for the local chain copy ----------
    const provider = new ethers.JsonRpcProvider(LOCAL);
    await provider.send("hardhat_mine", ["0x1"]);
    const erc20 = parseAbi(["function approve(address spender, uint256 amount)", "function transfer(address to, uint256 amount)"]);
    const read = ["function balanceOf(address) view returns (uint256)"];
    const usdcBase = (constants.ALL_SUPPORTED_NETWORKS as any).base.assets.USDC.address as string;
    const reader = new ethers.Contract(usdcBase, read, provider);
    const findHolder = (minimum: bigint) =>
      withTimeout(findHolderRaw(minimum), "Finding a token holder on the local chain copy");
    const sendAs = (from: string, to: string, data: string) =>
      withTimeout(sendAsRaw(from, to, data), "Sending a transaction on the local chain copy");
    async function findHolderRaw(minimum: bigint) {
      const tip = await provider.getBlockNumber();
      const seen = new Set<string>();
      for (let back = 0; back < 80; back++) {
        const toBlock = tip - back * 10;
        const logs = await provider.getLogs({ address: usdcBase, topics: [ethers.id("Transfer(address,address,uint256)")], fromBlock: toBlock - 9, toBlock });
        for (const log of logs.reverse()) {
          const to = ethers.getAddress("0x" + log.topics[2].slice(26));
          if (seen.has(to) || to === ethers.ZeroAddress) continue;
          seen.add(to);
          if ((await reader.balanceOf(to)) >= minimum) return to;
        }
      }
      throw new Error("no USDC holder found on the local copy");
    }
    async function sendAsRaw(from: string, to: string, data: string) {
      await provider.send("hardhat_impersonateAccount", [from]);
      await provider.send("hardhat_setBalance", [from, "0x56BC75E2D63100000"]);
      const hash: string = await provider.send("eth_sendTransaction", [{ from, to, data }]);
      const receipt = await provider.waitForTransaction(hash);
      if (!receipt || receipt.status !== 1) throw new Error("transaction reverted");
      return hash;
    }
    const mine = () => provider.send("hardhat_mine", ["0x" + (runtime.confirmationsRequired.base + 2).toString(16)]);
    const holder = await findHolder(200_000_000n);

    // ================= 1. USDC through the router =================
    console.log("[1] USDC on Base, through the router");
    const c1 = await invoices.createInvoiceForMerchant(merchant, { amount: 25, currency: "USDC", network: "base", order_id: "E2E-ROUTER" } as any);
    let inv1: any = c1.invoice;
    check(inv1.settlement_mode === "router_split" && (inv1.router_address || "").toLowerCase() === baseCfg.routerAddress.toLowerCase() && Number(inv1.fee_percent) === baseCfg.feePercent, `invoice is created for the v2 router with its ${baseCfg.feePercent}% fee`);
    const pub1 = await invoices.serializeInvoicePublic(inv1, merchant.name);
    const units1 = BigInt(pub1.pay_amount_units);
    const feeUnits1 = (units1 * routerFeeBps) / 10_000n;
    const merchantBefore: bigint = await reader.balanceOf(merchantEvm);
    const treasuryBefore: bigint = await reader.balanceOf(baseCfg.treasuryWallet);
    await sendAs(holder, pub1.token_address, encodeFunctionData({ abi: erc20, functionName: "approve", args: [pub1.router_address as `0x${string}`, units1] }));
    const hash1 = await sendAs(holder, pub1.router_address as string, encodeFunctionData({ abi: constants.PAYVIFY_ROUTER_ABI as any, functionName: "processPayment", args: [pub1.invoice_bytes32, pub1.merchant_wallet, pub1.token_address, units1] }));
    await mine();
    check((await reader.balanceOf(merchantEvm)) - merchantBefore === units1 - feeUnits1, `merchant received ${ethers.formatUnits(units1 - feeUnits1, 6)} USDC`);
    check((await reader.balanceOf(baseCfg.treasuryWallet)) - treasuryBefore === feeUnits1, `treasury received ${ethers.formatUnits(feeUnits1, 6)} USDC`);
    inv1 = await verifyAndSettleInvoice(inv1);
    check(inv1.status === "paid" && (inv1.tx_hash || "").toLowerCase() === hash1.toLowerCase() && Boolean(inv1.tx_verified_at), "the invoice is marked paid with that transaction");
    check((await ledgerRows(inv1.id)).length === 0, "no fee is owed: it was taken on-chain");
    const again = await verifyAndSettleInvoice((await reload(inv1.id))!);
    check(again.status === "paid" && again.paid_at === inv1.paid_at, "checking a paid invoice again changes nothing");

    // ================= 2. a store cannot opt out of the router =================
    const c2 = await invoices.createInvoiceForMerchant(merchant, { amount: 10, currency: "USDC", network: "base", order_id: "E2E-OPTOUT", settlement_mode: "direct_p2p" } as any);
    check(c2.invoice.settlement_mode === "router_split", "[2] asking for a direct transfer still gives a router invoice");

    // ================= 3. Bitcoin: paid in full to the merchant, fee owed =================
    console.log("[3] Bitcoin");
    const c3 = await invoices.createInvoiceForMerchant(merchant, { amount: btcUsd, currency: "BTC", network: "bitcoin", order_id: "E2E-BTC" } as any);
    check(c3.invoice.settlement_mode === "direct_p2p" && c3.invoice.merchant_wallet === btc.address && BigInt(c3.invoice.pay_amount_units) > 0n, `invoice is priced in BTC (${c3.invoice.pay_amount} BTC for $${btcUsd}) to the merchant's address`);
    // Make the invoice describe the real payment: its amount, a creation time just before it, and the payer's reported txid.
    await db.execute("UPDATE invoices SET pay_amount_units = $1, created_at = $2, tx_hash = $3 WHERE id = $4", [btc.sats.toString(), new Date((btc.time - 600) * 1000).toISOString(), btc.txid, c3.invoice.id]);
    const inv3 = await verifyAndSettleInvoice((await reload(c3.invoice.id))!);
    check(inv3.status === "paid" && inv3.tx_hash === btc.txid, "the real Bitcoin transaction is verified and the invoice marked paid");
    const l3 = await ledgerRows(inv3.id);
    check(l3.length === 1 && l3[0].kind === "accrual" && Math.abs(Number(l3[0].amount) - btcOwed) < 0.000001, `${fee}% of $${btcUsd} is recorded as owed ($${btcOwed})`);
    let state = await ledger.getFeeBalanceForUser(user.id);
    check(state.balanceUsd === Math.round(btcOwed * 100) / 100 && state.blocked, `the account's fee balance is $${state.balanceUsd.toFixed(2)} and over the $${limitUsd.toFixed(2)} limit`);

    // ================= 4. the limit =================
    console.log(`[4] the $${limitUsd.toFixed(2)} limit`);
    let refusal = "";
    try { await invoices.createInvoiceForMerchant(merchant, { amount: 50, currency: "BTC", network: "bitcoin", order_id: "E2E-BTC-2" } as any); }
    catch (e) { refusal = e instanceof FeeBalanceDueError ? e.code + ": " + e.message : "other: " + (e as Error).message; }
    check(refusal.startsWith("FEE_BALANCE_DUE"), "a new Bitcoin invoice is refused");
    console.log(`        message shown: "${refusal.replace("FEE_BALANCE_DUE: ", "")}"`);
    const c4 = await invoices.createInvoiceForMerchant(merchant, { amount: 15, currency: "USDC", network: "base", order_id: "E2E-STILL-OK" } as any);
    check(c4.invoice.settlement_mode === "router_split", "a USDC router invoice can still be created");

    // ================= 5. Solana paid by hand: accepted, fee owed =================
    console.log("[5] Solana USDC sent by hand");
    const solUsd = Math.max(1, Math.round(Number(sol.units) / 1e4) / 100);
    const c5 = await invoices.createInvoiceForMerchant(merchant, { amount: solUsd, currency: "USDC", network: "solana", order_id: "E2E-SOL" } as any);
    check(c5.invoice.settlement_mode === "router_split" && c5.invoice.treasury_wallet === solCfg.treasuryWallet && Number(c5.invoice.fee_percent) === fee, `invoice expects the split between merchant and treasury (${fee}%)`);
    await db.execute("UPDATE invoices SET pay_amount_units = $1, created_at = $2, tx_hash = $3 WHERE id = $4", [sol.units.toString(), new Date((sol.time - 120) * 1000).toISOString(), sol.signature, c5.invoice.id]);
    const inv5 = await verifyAndSettleInvoice((await reload(c5.invoice.id))!);
    check(inv5.status === "paid" && inv5.tx_hash === sol.signature, "the real Solana transfer is verified and the invoice marked paid");
    check(inv5.settlement_mode === "direct_p2p" && Number(inv5.fee_percent) === 0, "it is recorded as paid without the fee");
    const l5 = await ledgerRows(inv5.id);
    const expected5 = Math.round(Number(inv5.base_amount) * fee * 10000) / 1000000;
    check(l5.length === 1 && Math.abs(Number(l5[0].amount) - expected5) < 0.000002, `its fee is recorded as owed ($${expected5.toFixed(4)})`);

    // ================= 6. paying the balance =================
    console.log("[6] paying the fee balance");
    state = await ledger.getFeeBalanceForUser(user.id);
    const rawBalance = Number((await db.queryOne<any>("SELECT SUM(amount_usd)::text AS b FROM fee_ledger WHERE user_id = $1", [user.id])).b);
    const payUsd = Math.ceil(rawBalance * 100 - 1e-9) / 100;
    const c6 = await invoices.createInvoiceForMerchant(merchant, { amount: payUsd, currency: "USDC", network: "base", order_id: "FEE-E2E", description: "Payvify fee balance" } as any, { feeSettlement: true });
    let inv6 = c6.invoice;
    check(inv6.kind === "fee_settlement" && inv6.merchant_wallet.toLowerCase() === baseCfg.treasuryWallet.toLowerCase() && inv6.settlement_mode === "direct_p2p" && Number(inv6.fee_percent) === 0, `fee invoice of $${payUsd.toFixed(2)} pays the treasury directly`);
    const hash6 = await sendAs(holder, inv6.token_address, encodeFunctionData({ abi: erc20, functionName: "transfer", args: [inv6.merchant_wallet as `0x${string}`, BigInt(inv6.pay_amount_units)] }));
    await mine();
    inv6 = await verifyAndSettleInvoice(inv6);
    check(inv6.status === "paid" && (inv6.tx_hash || "").toLowerCase() === hash6.toLowerCase(), "the fee payment is found on-chain and marked paid");
    const l6 = await ledgerRows(inv6.id);
    check(l6.length === 1 && l6[0].kind === "payment" && Number(l6[0].amount) === -payUsd, `the balance is credited $${payUsd.toFixed(2)}`);
    state = await ledger.getFeeBalanceForUser(user.id);
    check(state.balanceUsd === 0 && !state.blocked, "the balance is back to $0.00");
    const c7 = await invoices.createInvoiceForMerchant(merchant, { amount: 50, currency: "BTC", network: "bitcoin", order_id: "E2E-BTC-3" } as any);
    check(c7.invoice.status === "pending", "Bitcoin invoices can be created again");

    const admin = await ledger.listAccountFeeBalances();
    check(admin.some((a) => a.user_id === user.id && a.accrued_usd > btcOwed && a.paid_usd === payUsd), "the operator's list shows this account's fees and payment");
  } finally {
    // Waits for the alerts and webhooks settlement started, then rolls back.
    await tx.rollback();
    const left = await client.query("SELECT (SELECT COUNT(*)::int FROM users WHERE username LIKE 'e2e\\_%') AS users, (SELECT COUNT(*)::int FROM invoices WHERE order_id LIKE 'E2E-%' OR order_id = 'FEE-E2E') AS invoices, (SELECT COUNT(*)::int FROM fee_ledger) AS ledger");
    console.log(`rolled back — test users left: ${left.rows[0].users} | test invoices left: ${left.rows[0].invoices} | ledger rows: ${left.rows[0].ledger}`);
    await client.end();
  }
  console.log(failed === 0 ? "FULL FLOW PASSED" : `${failed} CHECK(S) FAILED`);
}
main()
  .catch((e) => { failed++; console.log("ERR", e instanceof Error ? (e.stack || e.message).slice(0, 700) : e); })
  // Exit once the output has been written; a failed check gives a failing exit code.
  .finally(() => process.stdout.write("", () => process.exit(failed === 0 ? 0 : 1)));
