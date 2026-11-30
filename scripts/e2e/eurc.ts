// EURC end to end, through the application's real code, inside one database
// transaction that is rolled back.
//
//   Base (local copy):  fallback to a direct transfer while the router does not
//                       list EURC; after listing it, a euro invoice paid through
//                       the router with real EURC and settled.
//   Solana (mainnet):   the QR transaction for a EURC invoice, and a real EURC
//                       transfer accepted as a hand-sent payment.
//
// Needs the local copy of Base from `npm run e2e:fork`.
//
// Accounts, stores, invoices and the fee ledger are temporary copies (see
// _tx.ts): no live row is written or locked, and the transaction can never be
// committed by the code under test.
import "./_no-telegram";
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { randomBytes } from "node:crypto";
import { ethers } from "ethers";
import { withTimeout } from "./_timeout";
import { ACCOUNT_TABLES, insertRow, openTestTransaction, testStoreFrom, testUserFrom } from "./_tx";
import { encodeFunctionData, parseAbi } from "viem";
import { PublicKey, Transaction } from "@solana/web3.js";

const LOCAL = "http://127.0.0.1:8545";
let failed = 0;
function check(ok: boolean, label: string) {
  console.log(`${ok ? "   ok " : "   FAIL"} ${label}`);
  if (!ok) failed++;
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
const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const u64 = (data: Uint8Array) => { let v = 0n; for (let i = 8; i >= 1; i--) v = (v << 8n) | BigInt(data[i]); return v; };

async function main() {
  // Base reads go to the local copy; Solana to the public endpoints.
  const tx = await openTestTransaction({ shadow: ACCOUNT_TABLES, rpc: { base: [LOCAL], solana: SOL_RPCS } });
  const client = tx.client;

  try {
    const db = await import("../../src/lib/db");
    const constants = (await import("../../src/lib/chain-constants")) as any;
    const invoices = await import("../../src/lib/invoices");
    const { verifyAndSettleInvoice } = await import("../../src/lib/invoice-verification");
    const { getEurUsdRate } = await import("../../src/lib/price-feed");
    const route = await import("../../src/app/api/solana-pay/[invoice_id]/route");
    const { getRuntimeConfig } = await import("../../src/lib/runtime-config");

    const runtime = await getRuntimeConfig();
    const rate = await getEurUsdRate();
    const baseCfg = await invoices.getPlatformChainConfig("base");
    const solCfg = await invoices.getPlatformChainConfig("solana");
    const eurcBase: string = constants.ALL_SUPPORTED_NETWORKS.base.assets.EURC.address;
    const eurcSol: string = constants.ALL_SUPPORTED_NETWORKS.solana.assets.EURC.address;
    console.log(`live EUR/USD rate: ${rate}`);
    check(rate > 0.6 && rate < 2, "the euro rate comes from a live source and is plausible");

    // A real EURC transfer on Solana, to stand in for a payment sent by hand.
    let realSol: { signature: string; owner: string; units: bigint; time: number } | null = null;
    try {
      const sigs = await solRpc<Array<{ signature: string; err: unknown }>>("getSignaturesForAddress", [eurcSol, { limit: 40 }]);
      for (const s of sigs) {
        if (s.err || realSol) continue;
        let tx: any = null;
        try { tx = await solRpc<any>("getTransaction", [s.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]); } catch { continue; }
        if (!tx || tx.meta?.err || (tx.meta.logMessages || []).some((l: string) => l.includes("payvify:"))) continue;
        const pre = new Map<string, bigint>();
        for (const b of tx.meta.preTokenBalances || []) if (b.mint === eurcSol && b.owner) pre.set(b.owner, (pre.get(b.owner) || 0n) + BigInt(b.uiTokenAmount.amount));
        const post = new Map<string, bigint>();
        for (const b of tx.meta.postTokenBalances || []) if (b.mint === eurcSol && b.owner) post.set(b.owner, (post.get(b.owner) || 0n) + BigInt(b.uiTokenAmount.amount));
        for (const [owner, after] of post) {
          const delta = after - (pre.get(owner) || 0n);
          if (delta >= 1_000_000n && owner !== solCfg.treasuryWallet && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(owner)) { realSol = { signature: s.signature, owner, units: delta, time: Number(tx.blockTime) }; break; }
        }
      }
    } catch (e) { console.log("   (could not search Solana for a real EURC transfer: " + (e as Error).message.slice(0, 80) + ")"); }

    const tag = Date.now().toString(36);
    // Column templates from the live tables; every personal or secret field is replaced.
    const tmplUser = await db.queryOne<any>("SELECT * FROM public.users ORDER BY created_at ASC LIMIT 1");
    const tmplStore = await db.queryOne<any>("SELECT * FROM public.merchants ORDER BY created_at ASC LIMIT 1");
    const merchantEvm = ethers.Wallet.createRandom().address.toLowerCase();
    const merchantSol = realSol?.owner || new PublicKey(randomBytes(32)).toBase58();
    const user = testUserFrom(tmplUser, { id: `usr_e2e_${tag}`, username: `e2e_${tag}` });
    const store = testStoreFrom(tmplStore, { id: `mrc_e2e_${tag}`, user_id: user.id, name: "E2E Euro Store", api_key_hash: `e2e_${tag}`,
      wallet_base: merchantEvm, wallet_polygon: merchantEvm, wallet_arbitrum: merchantEvm, wallet_bsc: merchantEvm, wallet_base_sepolia: merchantEvm, solana_payout_address: merchantSol });
    for (const [table, row] of [["users", user], ["merchants", store]] as const) {
      const ins = insertRow(table, row);
      await db.execute(ins.text, ins.values);
    }
    const merchant = (await db.queryOne<any>("SELECT * FROM merchants WHERE id = $1", [store.id]))!;
    const ledgerRows = (id: string) => db.query<any>("SELECT kind, amount_usd::text AS amount FROM fee_ledger WHERE invoice_id = $1", [id]);

    // ---------- Base ----------
    const provider = new ethers.JsonRpcProvider(LOCAL);
    await provider.send("hardhat_mine", ["0x1"]);
    const erc20 = parseAbi(["function approve(address spender, uint256 amount)", "function transfer(address to, uint256 amount)"]);
    const reader = new ethers.Contract(eurcBase, ["function balanceOf(address) view returns (uint256)"], provider);
    const router = new ethers.Contract(baseCfg.routerAddress, ["function whitelistedTokens(address) view returns (bool)", "function owner() view returns (address)", "function setTokenWhitelist(address,bool)"], provider);
    const findHolder = (minimum: bigint) =>
      withTimeout(findHolderRaw(minimum), "Finding a token holder on the local chain copy");
    const sendAs = (from: string, to: string, data: string) =>
      withTimeout(sendAsRaw(from, to, data), "Sending a transaction on the local chain copy");
    async function sendAsRaw(from: string, to: string, data: string) {
      await provider.send("hardhat_impersonateAccount", [from]);
      await provider.send("hardhat_setBalance", [from, "0x56BC75E2D63100000"]);
      const hash: string = await provider.send("eth_sendTransaction", [{ from, to, data }]);
      const receipt = await provider.waitForTransaction(hash);
      if (!receipt || receipt.status !== 1) throw new Error("transaction reverted");
      return hash;
    }
    const mine = () => provider.send("hardhat_mine", ["0x" + (runtime.confirmationsRequired.base + 2).toString(16)]);
    async function findHolderRaw(minimum: bigint) {
      const tip = await provider.getBlockNumber();
      const seen = new Set<string>();
      // 100 blocks per query: the copy passes these to its upstream endpoint,
      // and free endpoints refuse wider ranges.
      for (let back = 0; back < 300; back++) {
        const toBlock = tip - back * 100;
        const logs = await provider.getLogs({ address: eurcBase, topics: [ethers.id("Transfer(address,address,uint256)")], fromBlock: toBlock - 99, toBlock });
        for (const log of logs.reverse()) {
          const to = ethers.getAddress("0x" + log.topics[2].slice(26));
          if (seen.has(to) || to === ethers.ZeroAddress) continue;
          seen.add(to);
          if ((await reader.balanceOf(to)) >= minimum) return to;
        }
      }
      throw new Error("no EURC holder found on the local copy");
    }

    console.log("[Base] while the router does not list EURC");
    const listedNow: boolean = await router.whitelistedTokens(eurcBase);
    console.log(`        router lists EURC on the copied chain: ${listedNow}`);
    if (!listedNow) {
      const a = await invoices.createInvoiceForMerchant(merchant, { amount: 100, amount_currency: "EUR", currency: "EURC", network: "base", order_id: "E2E-EURC-D1" } as any);
      check(a.invoice.settlement_mode === "direct_p2p" && a.invoice.router_address === null, "a EURC invoice falls back to a direct transfer instead of an unpayable router invoice");
      check(/^100\.\d{4}$/.test(a.invoice.pay_amount) && Math.abs(Number(a.invoice.base_amount) - Math.round(100 * rate * 100) / 100) < 0.011, `it asks for ${a.invoice.pay_amount} EURC and is valued at $${Number(a.invoice.base_amount).toFixed(2)}`);
      const b = await invoices.createInvoiceForMerchant(merchant, { amount: 100, amount_currency: "EUR", currency: "EURC", network: "base", order_id: "E2E-EURC-D2" } as any);
      check(b.invoice.pay_amount !== a.invoice.pay_amount, `a second invoice of the same amount asks for a different figure (${b.invoice.pay_amount}), so the two cannot be confused`);
      // The owner lists EURC, on the copy only.
      await sendAs(await router.owner(), baseCfg.routerAddress, new ethers.Interface(["function setTokenWhitelist(address,bool)"]).encodeFunctionData("setTokenWhitelist", [eurcBase, true]));
      (globalThis as any).__payvifyRouterWhitelistCache?.clear();
    }

    console.log("[Base] with EURC listed on the router");
    const c1 = await invoices.createInvoiceForMerchant(merchant, { amount: 250, amount_currency: "EUR", currency: "EURC", network: "base", order_id: "E2E-EURC-R1" } as any);
    let inv: any = c1.invoice;
    // The router takes the fee its contract holds (read on the chain copy), not a fixed 0.5%.
    const routerFeeUnits = (250_000_000n * BigInt(Math.round(baseCfg.feePercent * 100))) / 10_000n;
    check(inv.settlement_mode === "router_split" && inv.pay_amount === "250.00" && inv.pay_amount_units === "250000000" && Number(inv.fee_percent) === baseCfg.feePercent, `a 250 EUR invoice asks for exactly 250.00 EURC through the router (fee ${baseCfg.feePercent}%)`);
    check(Math.abs(Number(inv.base_amount) - Math.round(250 * rate * 100) / 100) < 0.011, `its dollar value for limits and reports is $${Number(inv.base_amount).toFixed(2)}`);
    const pub = await invoices.serializeInvoicePublic(inv, merchant.name);
    const holder = await findHolder(600_000_000n);
    const treasuryBefore: bigint = await reader.balanceOf(baseCfg.treasuryWallet);
    await sendAs(holder, eurcBase, encodeFunctionData({ abi: erc20, functionName: "approve", args: [pub.router_address as `0x${string}`, 250_000_000n] }));
    const hash = await sendAs(holder, pub.router_address as string, encodeFunctionData({ abi: constants.PAYVIFY_ROUTER_ABI, functionName: "processPayment", args: [pub.invoice_bytes32, pub.merchant_wallet, pub.token_address, 250_000_000n] }));
    await mine();
    check((await reader.balanceOf(merchantEvm)) === 250_000_000n - routerFeeUnits, `merchant received ${ethers.formatUnits(250_000_000n - routerFeeUnits, 6)} EURC`);
    check((await reader.balanceOf(baseCfg.treasuryWallet)) - treasuryBefore === routerFeeUnits, `treasury received ${ethers.formatUnits(routerFeeUnits, 6)} EURC`);
    inv = await verifyAndSettleInvoice(inv);
    check(inv.status === "paid" && (inv.tx_hash || "").toLowerCase() === hash.toLowerCase(), "the invoice is verified and marked paid");
    check((await ledgerRows(inv.id)).length === 0, "no fee is owed: it was taken on-chain");

    const usdPriced = await invoices.createInvoiceForMerchant(merchant, { amount: 100, currency: "EURC", network: "base", order_id: "E2E-EURC-USD" } as any);
    check(Number(usdPriced.invoice.base_amount) === 100 && Math.abs(Number(usdPriced.invoice.pay_amount) * rate - 100) < 0.02, `a $100 invoice paid in EURC asks for ${usdPriced.invoice.pay_amount} EURC at the live rate`);
    const eurInUsdc = await invoices.createInvoiceForMerchant(merchant, { amount: 100, amount_currency: "EUR", currency: "USDC", network: "base", order_id: "E2E-EUR-USDC" } as any);
    check(Math.abs(Number(eurInUsdc.invoice.pay_amount) - Math.round(100 * rate * 100) / 100) < 0.011, `a 100 EUR invoice paid in USDC asks for ${eurInUsdc.invoice.pay_amount} USDC`);
    let refused = "";
    try { await invoices.createInvoiceForMerchant(merchant, { amount: 10, currency: "EURC", network: "polygon", order_id: "E2E-EURC-POLY" } as any); } catch (e) { refused = (e as Error).message; }
    check(/not supported/i.test(refused), `EURC on a network where it does not exist is refused ("${refused}")`);

    // ---------- Solana ----------
    console.log("[Solana] EURC by QR");
    const s1 = await invoices.createInvoiceForMerchant(merchant, { amount: 40, amount_currency: "EUR", currency: "EURC", network: "solana", order_id: "E2E-EURC-SOL" } as any);
    check(s1.invoice.settlement_mode === "router_split" && s1.invoice.pay_amount === "40.00" && s1.invoice.token_address === eurcSol, "a 40 EUR invoice asks for 40.00 EURC with the fee split");
    const s1pub: any = await invoices.serializeInvoicePublic(s1.invoice as any, merchant.name);
    const solFeeUnits = BigInt(s1pub.fee_amount_units);
    const solMerchantUnits = BigInt(s1pub.merchant_amount_units);
    check(
      solFeeUnits + solMerchantUnits === 40_000_000n && Math.abs(Number(solFeeUnits) - (40_000_000 * runtime.effectiveFeePercent) / 100) <= 1,
      `the split is ${ethers.formatUnits(solMerchantUnits, 6)} + ${ethers.formatUnits(solFeeUnits, 6)} EURC (fee ${runtime.effectiveFeePercent}%)`
    );
    const ctx = { params: Promise.resolve({ invoice_id: s1.invoice.id }) };
    const payer = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
    const res = await route.POST(new Request("https://payvify.io/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ account: payer }) }), ctx);
    const body = await res.json();
    check(res.status === 200 && typeof body.transaction === "string", "the QR endpoint returns a transaction");
    if (body.transaction) {
      const tx = Transaction.from(Buffer.from(body.transaction, "base64"));
      const transfers = tx.instructions.filter((ix) => ix.programId.equals(TOKEN_PROGRAM) && ix.data[0] === 12);
      check(transfers.length === 2 && transfers.every((ix) => ix.keys[1].pubkey.toBase58() === eurcSol), "two transfers, both of the EURC mint");
      check(u64(transfers[0].data) === solMerchantUnits && u64(transfers[1].data) === solFeeUnits, "the merchant's and the treasury's shares go in two transfers of exactly those amounts");
    }

    if (realSol) {
      console.log("[Solana] a real EURC transfer, as a payment sent by hand");
      const eur = Math.max(1, Math.round(Number(realSol.units) / 1e4) / 100);
      const s2 = await invoices.createInvoiceForMerchant(merchant, { amount: eur, amount_currency: "EUR", currency: "EURC", network: "solana", order_id: "E2E-EURC-SOL-REAL" } as any);
      await db.execute("UPDATE invoices SET pay_amount_units = $1, created_at = $2, tx_hash = $3 WHERE id = $4", [realSol.units.toString(), new Date((realSol.time - 120) * 1000).toISOString(), realSol.signature, s2.invoice.id]);
      const settled = await verifyAndSettleInvoice((await db.queryOne<any>("SELECT * FROM invoices WHERE id = $1", [s2.invoice.id]))!);
      check(settled.status === "paid" && settled.tx_hash === realSol.signature, "the verifier recognises the EURC mint and marks the invoice paid");
      const rows = await ledgerRows(settled.id);
      const expected = Math.round(Number(settled.base_amount) * runtime.effectiveFeePercent * 10000) / 1000000;
      check(settled.settlement_mode === "direct_p2p" && rows.length === 1 && Math.abs(Number(rows[0].amount) - expected) < 0.000002, `its fee is recorded as owed in dollars ($${expected.toFixed(4)})`);
    } else {
      console.log("[Solana] no recent real EURC transfer found to test the hand-sent path");
    }
  } finally {
    // Waits for the alerts and webhooks settlement started, then rolls back.
    await tx.rollback();
    const left = await client.query("SELECT COUNT(*)::int AS n FROM invoices WHERE order_id LIKE 'E2E-%'");
    console.log(`rolled back — test invoices left: ${left.rows[0].n}`);
    await client.end();
  }
  console.log(failed === 0 ? "EURC FLOW PASSED" : `${failed} CHECK(S) FAILED`);
}
main()
  .catch((e) => { failed++; console.log("ERR", e instanceof Error ? (e.stack || e.message).slice(0, 700) : e); })
  .finally(() => process.stdout.write("", () => process.exit(failed === 0 ? 0 : 1)));
