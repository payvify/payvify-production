// The Solana QR path end to end: a real invoice (inside a rolled-back
// transaction, on temporary copies of the account tables; see _tx.ts), the
// real route handlers a phone wallet calls, and the returned transaction
// simulated on Solana mainnet.
import "./_no-telegram";
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { randomBytes } from "node:crypto";
import { PublicKey, Transaction } from "@solana/web3.js";
import { ACCOUNT_TABLES, insertRow, openTestTransaction, testStoreFrom, testUserFrom } from "./_tx";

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
const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const ata = async (owner: string, mint: string) =>
  (await PublicKey.findProgramAddress([new PublicKey(owner).toBytes(), TOKEN_PROGRAM.toBytes(), new PublicKey(mint).toBytes()], ATA_PROGRAM))[0].toBase58();
const u64 = (data: Uint8Array) => { let v = 0n; for (let i = 8; i >= 1; i--) v = (v << 8n) | BigInt(data[i]); return v; };

async function main() {
  const tx = await openTestTransaction({ shadow: ACCOUNT_TABLES, rpc: { solana: SOL_RPCS } });
  const client = tx.client;

  try {
    const db = await import("../../src/lib/db");
    const invoices = await import("../../src/lib/invoices");
    const route = await import("../../src/app/api/solana-pay/[invoice_id]/route");
    const solCfg = await invoices.getPlatformChainConfig("solana");

    const tag = Date.now().toString(36);
    // Column templates from the live tables; every personal or secret field is replaced.
    const tmplUser = await db.queryOne<any>("SELECT * FROM public.users ORDER BY created_at ASC LIMIT 1");
    const tmplStore = await db.queryOne<any>("SELECT * FROM public.merchants ORDER BY created_at ASC LIMIT 1");
    const merchantSol = new PublicKey(randomBytes(32)).toBase58();
    const user = testUserFrom(tmplUser, { id: `usr_e2e_${tag}`, username: `e2e_${tag}` });
    const store = testStoreFrom(tmplStore, { id: `mrc_e2e_${tag}`, user_id: user.id, name: "E2E Solana Store", api_key_hash: `e2e_${tag}`, solana_payout_address: merchantSol });
    for (const [table, row] of [["users", user], ["merchants", store]] as const) {
      const ins = insertRow(table, row);
      await db.execute(ins.text, ins.values);
    }
    const merchant = (await db.queryOne<any>("SELECT * FROM merchants WHERE id = $1", [store.id]))!;
    // Stand-in payers: wallets that really hold the asset, so the simulation is meaningful.
    const PAYERS: Record<string, string> = {
      USDC: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM",
      USDT: "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9",
      SOL: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM",
    };
    let payer = PAYERS.USDC;

    for (const c of [
      { currency: "USDC", amount: 10 },
      { currency: "USDT", amount: 10 },
      { currency: "SOL", amount: 3 },
    ] as const) {
      console.log(`[${c.currency}] $${c.amount} invoice`);
      payer = PAYERS[c.currency];
      const { invoice } = (await invoices.createInvoiceForMerchant(merchant, { amount: c.amount, currency: c.currency, network: "solana", order_id: `E2E-SOLQR-${c.currency}` } as any)) as { invoice: any };
      const pub = await invoices.serializeInvoicePublic(invoice, merchant.name);
      const split = invoice.settlement_mode === "router_split" && Number(invoice.fee_percent) > 0;
      // A SOL fee smaller than the rent-exempt minimum can only go to a treasury
      // account that already holds it; otherwise the invoice is paid whole to the
      // merchant and the fee is recorded as owed (invoices.ts). Tokens always split.
      if (c.currency === "SOL" && !split) {
        console.log("        the Solana treasury holds less than the rent-exempt minimum: this SOL invoice is paid directly");
      } else {
        check(split, `invoice has the fee split (${pub.merchant_pay_amount} to merchant, ${pub.fee_pay_amount} to treasury)`);
      }
      const ctx = { params: Promise.resolve({ invoice_id: invoice.id }) };
      const url = `https://payvify.io/api/solana-pay/${invoice.id}`;

      const meta = await (await route.GET(new Request(url), ctx)).json();
      check(typeof meta.label === "string" && /^https:\/\/.+\.(svg|png|webp)$/.test(meta.icon || ""), `wallet receives a label ("${meta.label}") and an icon`);

      const bad = await route.POST(new Request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ account: "not-an-address" }) }), ctx);
      check(bad.status === 400, "an invalid payer account is refused");

      const res = await route.POST(new Request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ account: payer }) }), ctx);
      const body = await res.json();
      check(res.status === 200 && typeof body.transaction === "string" && res.headers.get("access-control-allow-origin") === "*", "the endpoint returns a transaction, readable from a wallet's origin");
      if (!body.transaction) { console.log("        " + JSON.stringify(body)); continue; }

      const tx = Transaction.from(Buffer.from(body.transaction, "base64"));
      check(tx.feePayer?.toBase58() === payer, "the payer pays the network fee");
      if (c.currency === "SOL") {
        const transfers = tx.instructions.filter((ix) => ix.programId.toBase58() === "11111111111111111111111111111111");
        const lamports = transfers.map((ix) => { let v = 0n; for (let i = 11; i >= 4; i--) v = (v << 8n) | BigInt(ix.data[i]); return v; });
        const dests = transfers.map((ix) => ix.keys[1].pubkey.toBase58());
        if (split) {
          check(transfers.length === 2 && dests[0] === merchantSol && dests[1] === solCfg.treasuryWallet, "two transfers: merchant, then treasury");
          check(lamports[0] === BigInt(pub.merchant_amount_units) && lamports[1] === BigInt(pub.fee_amount_units) && lamports[0] + lamports[1] === BigInt(invoice.pay_amount_units), `amounts are ${lamports[0]} + ${lamports[1]} lamports = the invoice total`);
        } else {
          check(transfers.length === 1 && dests[0] === merchantSol && lamports[0] === BigInt(invoice.pay_amount_units), `one transfer of the whole ${lamports[0]} lamports to the merchant`);
        }
      } else {
        const transfers = tx.instructions.filter((ix) => ix.programId.equals(TOKEN_PROGRAM) && ix.data[0] === 12);
        const dests = transfers.map((ix) => ix.keys[2].pubkey.toBase58());
        check(transfers.length === 2 && dests[0] === (await ata(merchantSol, invoice.token_address)) && dests[1] === (await ata(solCfg.treasuryWallet, invoice.token_address)), "two token transfers: to the merchant's and the treasury's token accounts");
        check(u64(transfers[0].data) === BigInt(pub.merchant_amount_units) && u64(transfers[1].data) === BigInt(pub.fee_amount_units) && u64(transfers[0].data) + u64(transfers[1].data) === BigInt(invoice.pay_amount_units), `amounts are ${u64(transfers[0].data)} + ${u64(transfers[1].data)} units = the invoice total`);
      }
      const memo = tx.instructions.find((ix) => ix.programId.toBase58().startsWith("Memo"));
      check(Boolean(memo) && new TextDecoder().decode(memo!.data) === pub.payment_memo && tx.instructions.some((ix) => ix.keys.some((k) => k.pubkey.toBase58() === pub.solana_reference)), "it carries this invoice's memo and reference key");

      const sim = await solRpc<any>("simulateTransaction", [body.transaction, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed" }]);
      check(sim.value.err === null, `Solana mainnet accepts it in simulation${sim.value.err ? " — " + JSON.stringify(sim.value.err) : ""}`);
    }

    // An expired invoice must not hand out a transaction.
    const { invoice: old } = await invoices.createInvoiceForMerchant(merchant, { amount: 5, currency: "USDC", network: "solana", order_id: "E2E-SOLQR-OLD" } as any);
    await db.execute("UPDATE invoices SET expires_at = $1 WHERE id = $2", [new Date(Date.now() - 60000).toISOString(), old.id]);
    const gone = await route.POST(new Request("https://payvify.io/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ account: payer }) }), { params: Promise.resolve({ invoice_id: old.id }) });
    check(gone.status === 410, "an expired invoice gives no transaction");
  } finally {
    // Waits for the work the routes started after answering, then rolls back.
    await tx.rollback();
    const left = await client.query("SELECT COUNT(*)::int AS n FROM invoices WHERE order_id LIKE 'E2E-%'");
    console.log(`rolled back — test invoices left: ${left.rows[0].n}`);
    await client.end();
  }
  console.log(failed === 0 ? "SOLANA QR PATH PASSED" : `${failed} CHECK(S) FAILED`);
}
main()
  .catch((e) => { failed++; console.log("ERR", e instanceof Error ? (e.stack || e.message).slice(0, 600) : e); })
  // Exit once the output has been written; a failed check gives a failing exit code.
  .finally(() => process.stdout.write("", () => process.exit(failed === 0 ? 0 : 1)));
