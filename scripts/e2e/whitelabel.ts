// White-label and image uploads end to end, inside one database transaction
// that is rolled back. Accounts, stores, invoices, the fee ledger and images
// live in temporary tables that shadow the real ones (see _tx.ts), with the
// white-label migration of db.ts applied to the copies; no live row is
// written or locked.
import "./_no-telegram";
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { readFileSync } from "node:fs";
import { randomBytes } from "crypto";
import { Wallet } from "ethers";
import sharp from "sharp";
import { ACCOUNT_TABLES, insertRow, openTestTransaction, testStoreFrom, testUserFrom } from "./_tx";

let failed = 0;
function check(ok: boolean, label: string, extra?: unknown) {
  console.log(`${ok ? "   ok " : "   FAIL"} ${label}`);
  if (!ok) {
    failed++;
    if (extra !== undefined) console.log("        ", JSON.stringify(extra).slice(0, 300));
  }
}
const deferred = new Set<Promise<void>>();
(globalThis as any).__payvifyDeferredTasks = deferred;
async function drain() {
  for (let i = 0; i < 100 && deferred.size > 0; i++) await Promise.allSettled([...deferred]);
}

async function main() {
  // The white-label migration exactly as db.ts has it, replayed on the copies
  // before the transaction becomes read-only (its CREATE TABLE makes a
  // temporary table when image_assets has no live table yet).
  const dbSource = readFileSync("src/lib/db.ts", "utf8");
  const ddl = /const WHITELABEL_MEDIA_TOUR_DDL = `([\s\S]*?)`;/.exec(dbSource)?.[1];
  if (!ddl) throw new Error("WHITELABEL_MEDIA_TOUR_DDL not found in src/lib/db.ts");
  const tx = await openTestTransaction({ shadow: [...ACCOUNT_TABLES, "image_assets"], tempDdl: [ddl] });
  const client = tx.client;

  try {
    const db = await import("../../src/lib/db");
    const inv = await import("../../src/lib/invoices");
    const settlement = await import("../../src/lib/invoice-settlement");
    const wl = await import("../../src/lib/whitelabel");
    const images = await import("../../src/lib/image-assets");
    const media = await import("../../src/app/media/[id]/route");
    const runtime = await (await import("../../src/lib/runtime-config")).getRuntimeConfig({ bypassCache: true });

    const tag = Date.now().toString(36);
    // Column templates from the live tables; every personal or secret field is replaced.
    const tmplStore = await db.queryOne<any>("SELECT * FROM public.merchants ORDER BY created_at ASC LIMIT 1");
    const tmplUser = await db.queryOne<any>("SELECT * FROM public.users ORDER BY created_at ASC LIMIT 1");
    const user = testUserFrom(tmplUser, { id: `usr_e2e_wl_${tag}`, username: `e2e_wl_${tag}` });
    {
      const ins = insertRow("users", user);
      await db.execute(ins.text, ins.values);
    }
    const makeStore = async (suffix: string, whiteLabel: boolean) => {
      const evm = Wallet.createRandom().address;
      const store = testStoreFrom(tmplStore, {
        id: `mrc_e2e_wl_${suffix}_${tag}`,
        user_id: user.id,
        name: `E2E WL ${suffix}`,
        api_key_hash: `e2e_wl_${suffix}_${tag}`,
        wallet_base: evm,
        wallet_polygon: evm,
        wallet_arbitrum: evm,
        wallet_bsc: evm,
        wallet_base_sepolia: evm,
        is_whitelabel: whiteLabel ? 1 : 0,
        whitelabel_brand_name: whiteLabel ? "Acme Shop" : null,
        whitelabel_accent_color: whiteLabel ? "#123456" : null,
        whitelabel_support_email: whiteLabel ? "help@acme.test" : null,
      });
      const ins = insertRow("merchants", store);
      await db.execute(ins.text, ins.values);
      return (await db.queryOne<any>("SELECT * FROM merchants WHERE id = $1", [store.id]))!;
    };
    let n = 0;
    const payInvoice = async (merchant: any, amount: number) => {
      const created: any = await inv.createInvoiceForMerchant(merchant, { order_id: `E2E-WL-${++n}`, amount, network: "base", currency: "USDC" } as any);
      const row = (await db.queryOne<any>("SELECT * FROM invoices WHERE id = $1", [created.responsePayload.invoice_id]))!;
      const out = await settlement.settleInvoiceAsPaid({
        invoice: row,
        txHash: `0x${randomBytes(32).toString("hex")}`,
        confirmations: 3,
        metadataJson: row.metadata_json,
      });
      await drain();
      const ledger = await db.query<{ kind: string; amount_usd: string }>("SELECT kind, amount_usd FROM fee_ledger WHERE invoice_id = $1 ORDER BY kind", [row.id]);
      return { outcome: out.outcome, row, ledger };
    };

    console.log("status and surcharge");
    const wlStore = await makeStore("on", true);
    const plain = await makeStore("off", false);
    const s0 = await wl.getWhiteLabelStatus(wlStore, runtime);
    check(s0.enabled && s0.active && s0.surchargePercent === runtime.whitelabelSurchargeBps / 100, `a new white-label store pays the surcharge (${s0.surchargePercent}%)`);
    check(s0.brandName === "Acme Shop" && s0.accentColor === "#123456", "its branding is read back");

    const p1 = await payInvoice(wlStore, 25);
    const surcharge = p1.ledger.find((l) => l.kind === "surcharge");
    check(p1.outcome === "settled", "a white-label invoice settles");
    check(Boolean(surcharge) && Math.abs(Number(surcharge!.amount_usd) - 25 * (runtime.whitelabelSurchargeBps / 10000)) < 1e-9, `the surcharge is on the fee balance (${surcharge?.amount_usd} USD)`, p1.ledger);
    const p2 = await payInvoice(plain, 25);
    check(!p2.ledger.some((l) => l.kind === "surcharge"), "a store without white-label pays no surcharge");

    // The free tier: settled volume at the threshold.
    await db.execute("UPDATE invoices SET base_amount = $1 WHERE id = $2", [runtime.whitelabelFreeThresholdUsd, p1.row.id]);
    const s1 = await wl.getWhiteLabelStatus(wlStore, runtime);
    check(s1.freeTierUnlocked && s1.surchargePercent === 0, "from the threshold on, white-label is free");
    const p3 = await payInvoice(wlStore, 40);
    check(!p3.ledger.some((l) => l.kind === "surcharge"), "and no surcharge is recorded any more");

    // A fee balance at its limit pauses the branding, never the payments.
    await db.execute(
      "INSERT INTO fee_ledger (id, user_id, merchant_id, kind, amount_usd, invoice_id, network, note, created_at) VALUES ($1, $2, $3, 'adjustment', 6, NULL, NULL, 'e2e', $4)",
      [`fl_e2e_${tag}`, user.id, wlStore.id, new Date().toISOString()]
    );
    const s2 = await wl.getWhiteLabelStatus(wlStore, runtime);
    check(s2.suspended && !s2.active, "with the fee balance at its limit the branding pauses");

    console.log("image uploads");
    const png = await sharp({ create: { width: 900, height: 300, channels: 4, background: { r: 18, g: 52, b: 86, alpha: 1 } } }).png().toBuffer();
    const stored = await images.storeImageUpload({ input: png, kind: "whitelabel_logo", ownerType: "merchant", ownerId: wlStore.id });
    check(/^\/media\/img_[0-9a-f]{32}$/.test(stored.url) && stored.width <= 480, `stored as WebP (${stored.sizeBytes} bytes, ${stored.width}x${stored.height})`);
    const again = await images.storeImageUpload({ input: png, kind: "whitelabel_logo", ownerType: "merchant", ownerId: wlStore.id });
    check(again.id === stored.id, "the same image is stored once");
    const res = await media.GET(new Request(`https://payvify.io${stored.url}`), { params: Promise.resolve({ id: stored.id }) });
    const body = Buffer.from(await res.arrayBuffer());
    check(
      res.status === 200 && res.headers.get("content-type") === "image/webp" && body.subarray(8, 12).toString() === "WEBP",
      "/media serves it as WebP"
    );
    check(/immutable/.test(res.headers.get("cache-control") || ""), "cached for a year (the URL changes with the image)");
    check(/sandbox/.test(res.headers.get("content-security-policy") || ""), "served with a sandboxing CSP");
    const missing = await media.GET(new Request("https://payvify.io/media/img_0"), { params: Promise.resolve({ id: "img_0" }) });
    check(missing.status === 404, "an unknown or malformed id is 404");
  } finally {
    await drain();
    await tx.rollback();
    const left = await client.query(
      `SELECT (SELECT COUNT(*)::int FROM users WHERE username LIKE 'e2e\\_wl\\_%') AS users,
              (SELECT COUNT(*)::int FROM fee_ledger WHERE id LIKE 'fl\\_e2e\\_%') AS ledger`
    );
    console.log(`rolled back — test users left: ${left.rows[0].users} | test ledger rows left: ${left.rows[0].ledger}`);
    await client.end();
  }
  console.log(failed === 0 ? "WHITE-LABEL PASSED" : `${failed} CHECK(S) FAILED`);
}
main()
  .catch((e) => {
    failed++;
    console.log("ERR", e instanceof Error ? (e.stack || e.message).slice(0, 900) : e);
  })
  .finally(() => process.stdout.write("", () => process.exit(failed === 0 ? 0 : 1)));
