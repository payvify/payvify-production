/**
 * Database suite (opt-in: npm run verify -- --db with PAYVIFY_VERIFY_ALLOW_PROD=1).
 *
 * Runs the application's real code against the database in .env.local inside
 * the safety harness (scripts/verify/db/harness.ts): one transaction, every
 * live table shadowed by a temporary copy, live tables read-only, ROLLBACK at
 * the end. Network access is limited to read-only public chain and price APIs;
 * Telegram, email and the AML oracle are answered locally; webhooks go to a
 * receiver on this machine.
 *
 * What it proves: invoices can be created on each of the 22 mainnet rails and
 * as the customer's choice; settlement records the fee for a direct rail and
 * none for a router rail; the webhook is signed and shaped as documented; the
 * fee-balance limit, a paused coin and per-rail limits refuse invoices with
 * their codes; creation is idempotent per order; the public API refuses bad
 * keys and bad requests.
 */
import { config } from "dotenv";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { CheckRecorder, SkipCheck, expect, lines } from "../lib/recorder";
import { describeError } from "../lib/sanitize";
import { HARNESS_SETTINGS, HarnessRefusal, harnessOpenResult, openVerifyHarness, rollbackOnExit, type CloseReport, type VerifyHarness } from "../db/harness";
import { PRICE_HOSTS, TRON_EXTRA_HOSTS, installNetworkGuards, parsePublicFallbackUrls, pinRpcPool, type NetworkGuard } from "../db/network-guard";
import { insertStatement, newTestAccount, payoutAddressFor, randomTxHash, testStoreRow, testUserRow, type TestAccount } from "../db/fixtures";
import { inspectWebhookDelivery, startWebhookReceiver, type WebhookReceiver } from "../lib/webhook-receiver";

const ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
config({ path: join(ROOT, ".env.local"), quiet: true });

const rec = new CheckRecorder("db");
const deferred = new Set<Promise<void>>();
(globalThis as { __payvifyDeferredTasks?: Set<Promise<void>> }).__payvifyDeferredTasks = deferred;
(globalThis as { __payvifyDbReady?: boolean }).__payvifyDbReady = true;

/** Waits for work started after a response (notifications, webhooks). */
async function drain(timeoutMs = 30_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (deferred.size > 0) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return false;
    await Promise.race([Promise.allSettled([...deferred]), new Promise((r) => setTimeout(r, Math.min(remaining, 1000)))]);
  }
  return true;
}

type Row = Record<string, unknown>;
type CreateResult = { invoice: Row & { id: string }; responsePayload: Row; reused: boolean };

const AREA = {
  harness: "Safety harness",
  config: "Configuration",
  create: "Invoice creation",
  settle: "Settlement and fees",
  webhook: "Webhooks",
  rails: "Rail controls",
  idem: "Idempotency",
  api: "Public API",
} as const;

let harnessRef: VerifyHarness | null = null;
rollbackOnExit(() => harnessRef);

const WATCHDOG_CHECK = {
  id: "db.watchdog",
  area: AREA.harness,
  proves: "No other database session waited for a lock this run held, and the run's transaction stayed within its time limit (checked every second on a second connection).",
};
let watchdogTripped = false;

/** The watchdog ended the transaction: record why and stop the suite now. */
function onWatchdogTrip(reason: string): void {
  if (watchdogTripped) return;
  watchdogTripped = true;
  harnessRef = null;
  rec.record(
    WATCHDOG_CHECK,
    "FAIL",
    lines(
      reason,
      "The run stopped here so that it could not hold up the live database. If a deployment or a migration was running, run the suite again once it is done."
    )
  );
  rec.finish();
}

async function main() {
  // ---------------------------------------------------------------- network
  const fallbacks = parsePublicFallbackUrls(readFileSync(join(ROOT, "src", "lib", "rpc-manager.ts"), "utf8"));
  const { hosts } = pinRpcPool(fallbacks);
  const guard: NetworkGuard = installNetworkGuards({ allowHosts: [...hosts, ...PRICE_HOSTS, ...TRON_EXTRA_HOSTS] });
  const receiver: WebhookReceiver = await startWebhookReceiver();

  // ---------------------------------------------------------------- harness
  let harness: VerifyHarness;
  try {
    harness = await openVerifyHarness({ projectRoot: ROOT, log: (l) => rec.note(l), onWatchdogTrip });
    harnessRef = harness;
  } catch (err) {
    if (watchdogTripped) return;
    // SKIP only when the run was not meant to happen now; a refusal caused by a defect is a FAIL.
    const result = harnessOpenResult(err);
    const reason = err instanceof HarnessRefusal ? err.message : describeError(err);
    rec.record(
      { id: "db.harness", area: AREA.harness, proves: "The database suite runs only inside a rolled-back, read-only-for-live-tables transaction." },
      result,
      result === "SKIP" ? reason : `The harness did not open: ${reason}`
    );
    await receiver.close();
    guard.restore();
    rec.finish();
    return;
  }
  rec.record(
    {
      id: "db.harness",
      area: AREA.harness,
      proves: "Every live table is shadowed by a temporary copy, the transaction refuses writes to live tables (probe answered 25006), and limits are set.",
    },
    "PASS",
    lines(
      `${harness.shadowed.length} tables shadowed; live write probe: ${harness.liveWriteProbeCode} (read-only transaction).`,
      `statement_timeout ${HARNESS_SETTINGS.statementTimeout}, lock_timeout ${HARNESS_SETTINGS.lockTimeout}, idle_in_transaction_session_timeout ${HARNESS_SETTINGS.idleInTransactionTimeout}${
        harness.serverTransactionTimeout ? `, transaction_timeout ${harness.serverTransactionTimeout}` : " (the server has no transaction_timeout; the watchdog and the runner's time limit bound the transaction)"
      }.`,
      `Lock watchdog: every ${HARNESS_SETTINGS.watchdogIntervalMs / 1000} s, transaction limit ${harness.maxTransactionMs / 60_000} min.`,
      harness.appliedMigrations.length
        ? `Pending migrations replayed on the copies only, each statement checked: ${harness.appliedMigrations.join(", ")}. Do not deploy while the suite runs.`
        : "No pending schema migration."
    )
  );

  const account: TestAccount = newTestAccount();
  rec.addSecret(account.apiKey);
  rec.addSecret(account.webhookSecret);
  const createdInvoiceIds: string[] = [];
  let close: CloseReport | null = null;
  try {
    await runChecks(harness, account, receiver, createdInvoiceIds);
  } finally {
    await drain();
    // After a watchdog stop the transaction is already over and the suite is exiting.
    if (!watchdogTripped) {
      const watchStats = { ...harness.watchdog.stats };
      close = await harness.close({ users: [account.userId], merchants: [account.storeId], invoices: createdInvoiceIds });
      harnessRef = null;
      await receiver.close();
      guard.restore();
      if (!watchdogTripped) {
        rec.record(
          WATCHDOG_CHECK,
          "PASS",
          `${watchStats.polls} checks over ${Math.round(watchStats.openForMs / 1000)} s; no session waited for this run (limit ${harness.maxTransactionMs / 60_000} min).`
        );
      }
    }
  }
  if (watchdogTripped || !close) return;
  rec.record(
    {
      id: "db.cleanup",
      area: AREA.harness,
      proves: "The run took no lock beyond AccessShareLock on any live table, ended in ROLLBACK, and left none of its rows or temporary tables behind.",
    },
    close.rolledBack && !close.locks.length && Object.values(close.leftovers).every((n) => n === 0) && close.tempTablesLeft === 0 ? "PASS" : "FAIL",
    lines(
      `Rolled back: ${close.rolledBack ? "yes" : `no${close.rollbackError ? ` (${close.rollbackError})` : ""}`}.`,
      close.locks.length ? `Locks on live tables: ${close.locks.map((l) => `${l.relname} ${l.mode}`).join(", ")}` : "Locks on live tables: only AccessShareLock (reads).",
      `Run rows in the live tables after the rollback: ${Object.entries(close.leftovers).map(([t, n]) => `${t} ${n}`).join(", ")}.`,
      `Temporary tables left: ${close.tempTablesLeft}.`,
      `Statements: ${harness.pool.stats.statements}, transactions: ${harness.pool.stats.transactions}, refused: ${harness.pool.stats.refused}${harness.pool.refusals.length ? ` (${harness.pool.refusals.join(" | ")})` : ""}.`
    )
  );
  rec.record(
    {
      id: "db.network",
      area: AREA.harness,
      proves: "Nothing left this machine except read-only chain and price requests: Telegram, email and the AML oracle were answered locally and no transaction broadcast was attempted.",
    },
    guard.traffic.refusedWrites.length ? "FAIL" : "PASS",
    lines(
      `Read-only requests allowed: ${guard.traffic.allowed}. Telegram calls answered locally: ${guard.traffic.telegram}. Emails intercepted: ${guard.traffic.resend.length}. AML lookups answered locally: ${guard.traffic.aml}.`,
      guard.traffic.blocked.length ? `Blocked hosts: ${guard.traffic.blocked.join(", ")}` : "No request was blocked.",
      guard.traffic.refusedWrites.length ? `Refused broadcasts: ${guard.traffic.refusedWrites.join(", ")}` : ""
    )
  );
  rec.finish();
}

async function runChecks(h: VerifyHarness, account: TestAccount, receiver: WebhookReceiver, createdIds: string[]) {
  const db = await import("../../../src/lib/db");
  const invoices = await import("../../../src/lib/invoices");
  const runtimeConfig = await import("../../../src/lib/runtime-config");
  const railControls = await import("../../../src/lib/rail-controls");
  const constants = await import("../../../src/lib/chain-constants");
  const settlement = await import("../../../src/lib/invoice-settlement");
  const webhooks = await import("../../../src/lib/webhooks");
  const feeStore = await import("../../../src/lib/fee-ledger-store");
  const feeLedger = await import("../../../src/lib/fee-ledger");
  const security = await import("../../../src/lib/security");
  const rpc = await import("../../../src/lib/rpc-manager");
  const invoiceRail = await import("../../../src/lib/invoice-rail");
  const unique = await import("../../../src/lib/unique-amounts");
  const v1Create = await import("../../../src/app/api/v1/invoices/route");
  const v1Invoice = await import("../../../src/app/api/v1/invoices/[invoice_id]/route");

  const exec = h.exec;
  const setSetting = async (key: string, value: string | null) => {
    if (value === null) await exec("DELETE FROM system_settings WHERE key = $1", [key]);
    else await db.setSystemSetting(key, value);
    runtimeConfig.invalidateRuntimeConfigCache();
  };
  const loadInvoice = async (id: string) => (await exec<Row>("SELECT * FROM invoices WHERE id = $1", [id]))[0] ?? null;
  const ledgerFor = (id: string) => exec<{ kind: string; amount_usd: string }>("SELECT kind, amount_usd::text AS amount_usd FROM fee_ledger WHERE invoice_id = $1 ORDER BY kind", [id]);

  // ------------------------------------------------------------- configuration
  let live = await runtimeConfig.getRuntimeConfig({ bypassCache: true });
  const liveSummary = lines(
    `Live fee ${live.effectiveFeePercent}%${live.promoZeroFee ? " (zero-fee promotion on)" : ""}; invoice window ${live.invoiceExpiryMinutes} min; amounts $${live.minInvoiceUsd} to $${live.maxInvoiceUsd}.`,
    `Live networks on: ${live.enabledChainKeys.join(", ") || "none"}.`,
    live.disabledRails.length ? `Live coins paused: ${live.disabledRails.join(", ")}.` : "No coin paused live.",
    Object.keys(live.railLimits).length ? `Live per-coin limits: ${JSON.stringify(live.railLimits)}.` : "No per-coin limits live.",
    live.maintenanceCheckoutPaused ? "Live checkout is PAUSED for maintenance." : "Live checkout is open."
  );
  // The copies get every mainnet network and coin on, so all 22 rails are exercised.
  const mainnetNetworks = [...new Set(railControls.MAINNET_RAILS.map((r) => r.network))];
  for (const net of mainnetNetworks) await db.setSystemSetting(`chain_enabled_${net}`, "true");
  await exec("DELETE FROM system_settings WHERE key = ANY($1::text[])", [["disabled_rails_json", "rail_limits_json"]]);
  await exec("UPDATE system_settings SET value = 'false' WHERE key IN ('maintenance_checkout_paused', 'maintenance_mode')");
  let forcedFee = false;
  runtimeConfig.invalidateRuntimeConfigCache();
  live = await runtimeConfig.getRuntimeConfig({ bypassCache: true });
  if (live.effectiveFeePercent <= 0) {
    await exec("UPDATE platform_settings SET promo_zero_fee = 0, fee_percent = 0.5 WHERE id = 1");
    await exec("DELETE FROM system_settings WHERE key = 'platform_fee_bps'");
    forcedFee = true;
  }
  runtimeConfig.invalidateRuntimeConfigCache();
  const runtime = await runtimeConfig.getRuntimeConfig({ bypassCache: true });
  const fee = runtime.effectiveFeePercent;
  rec.record(
    { id: "db.config", area: AREA.config, proves: "The runtime configuration loads from the live settings; the copies used for the run have every rail switched on." },
    "PASS",
    lines(
      liveSummary,
      `For this run (temporary copies only): every mainnet network on, no coin paused, no per-coin limit, checkout open, fee ${fee}%${forcedFee ? " (set because the live fee is 0, so fee accrual can be checked)" : ""}.`
    )
  );

  // -------------------------------------------------------------- test store
  const now = new Date().toISOString();
  const helpers = { sha256Hex: security.sha256Hex, encrypt: security.encryptAesGcm };
  await rec.run(
    { id: "db.fixtures", area: AREA.create, proves: "A test user and store with a valid payout address on all 9 networks can be written (to the temporary copies)." },
    async () => {
      const user = testUserRow(account, helpers, now);
      const store = testStoreRow(account, helpers, receiver.url, now);
      for (const [table, row] of [
        ["users", user],
        ["merchants", store],
      ] as const) {
        const required = await exec<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns
            WHERE table_schema LIKE 'pg_temp%' AND table_name = $1 AND is_nullable = 'NO' AND column_default IS NULL`,
          [table]
        );
        const missing = required.map((r) => r.column_name).filter((c) => !(c in row));
        expect(!missing.length, `${table} has required columns the fixture does not fill: ${missing.join(", ")}`);
        const ins = insertStatement(table, row);
        await exec(ins.text, ins.values);
      }
      const validators: Record<string, (a: string) => boolean> = {
        base: constants.isValidEvmAddress,
        solana: constants.isValidSolanaAddress,
        bitcoin: constants.isValidBitcoinAddress,
        litecoin: constants.isValidLitecoinAddress,
        dogecoin: constants.isValidDogecoinAddress,
        tron: constants.isValidTronAddress,
      };
      const invalid = Object.entries(validators)
        .filter(([net, ok]) => !ok(payoutAddressFor(account.addresses, net)))
        .map(([net]) => net);
      expect(!invalid.length, `Generated payout addresses rejected by the validators: ${invalid.join(", ")}`);
      return `Store ${account.storeId}; webhook to the local receiver.`;
    }
  );
  const merchant = (await exec<Row>("SELECT * FROM merchants WHERE id = $1", [account.storeId]))[0];
  if (!merchant) throw new Error("the test store could not be read back");
  // The application's own type for a store row.
  const store = merchant as unknown as Parameters<typeof invoices.createInvoiceForMerchant>[0];

  // ------------------------------------------------------ chain reachability
  const evmNetworks = mainnetNetworks.filter((n) => constants.isEvmNetwork(n)) as Array<"base" | "polygon" | "arbitrum" | "bsc">;
  const rpcOk = new Map<string, boolean>();
  for (const net of evmNetworks) {
    try {
      await rpc.withRpcFailover(net, (client) => client.getBlockNumber());
      rpcOk.set(net, true);
    } catch {
      rpcOk.set(net, false);
    }
  }
  const unreachable = [...rpcOk.entries()].filter(([, ok]) => !ok).map(([n]) => n);
  rec.note(unreachable.length ? `No public RPC answered for ${unreachable.join(", ")}: their rails are skipped.` : "Every EVM network answered on its public RPC.");

  let orderSeq = 0;
  const nextOrder = (label: string) => `VERIFY-${account.tag}-${label}-${++orderSeq}`;
  const create = async (input: Row, options?: { feeSettlement?: boolean; reuseOpenOrderInvoice?: boolean }): Promise<CreateResult> => {
    const out = (await invoices.createInvoiceForMerchant(store, input as unknown as Parameters<typeof invoices.createInvoiceForMerchant>[1], options)) as unknown as CreateResult;
    const id = String(out.invoice?.id ?? (out.responsePayload as Row)?.invoice_id ?? "");
    if (id && !createdIds.includes(id)) createdIds.push(id);
    return out;
  };
  const amountFor = (network: string, currency: string, usd = 25) => {
    const { minUsd, maxUsd } = runtimeConfig.railLimitsInConfig(runtime, network, currency);
    return Math.min(Math.max(usd, minUsd), maxUsd);
  };
  const appBase = (process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io").replace(/\/$/, "");

  // ------------------------------------------------------------ 22 rails
  const created = new Map<string, Row & { id: string }>();
  for (const rail of railControls.MAINNET_RAILS) {
    const { network, currency, key } = rail;
    await rec.run(
      {
        id: `db.rail.${network}.${currency}`,
        area: AREA.create,
        proves: `An invoice in ${currency} on ${constants.ALL_SUPPORTED_NETWORKS[network].name} is created with the right asset, payout address, amount, expiry and settlement mode.`,
        timeoutMs: 90_000,
      },
      async () => {
        if (rpcOk.get(network) === false) throw new SkipCheck(`No public RPC endpoint of ${network} answered, so its block number cannot be read.`);
        const amount = amountFor(network, currency);
        let out: CreateResult;
        try {
          out = await create({ amount, network, currency, order_id: nextOrder(key) });
        } catch (err) {
          if (err instanceof invoices.CheckoutPausedError && err.code === "PRICE_UNAVAILABLE") {
            throw new SkipCheck(`No live ${currency} price could be read right now (${err.message}); the external suite checks the price feeds.`);
          }
          throw err;
        }
        const inv = out.invoice;
        const asset = constants.ALL_SUPPORTED_NETWORKS[network].assets[currency];
        const problems: string[] = [];
        const want = (ok: unknown, msg: string) => {
          if (!ok) problems.push(msg);
        };
        want(/^inv_[0-9a-f]{20}$/.test(inv.id), `id ${inv.id} is not inv_ + 20 hex`);
        want(inv.status === "pending", `status ${String(inv.status)}`);
        want(inv.network === network && inv.currency === currency, `stored as ${String(inv.network)}:${String(inv.currency)}`);
        want(inv.kind === "payment", `kind ${String(inv.kind)}`);
        want(inv.token_address === asset?.address && Number(inv.token_decimals) === asset?.decimals, `asset ${String(inv.token_address)}/${String(inv.token_decimals)} differs from chain-constants`);
        want(inv.invoice_bytes32 === constants.invoiceIdToBytes32(inv.id), "invoice_bytes32 is not derived from the id");
        want(inv.payment_family === constants.getChainFamily(network), `payment_family ${String(inv.payment_family)}`);
        const payout = payoutAddressFor(account.addresses, network);
        const merchantWallet = String(inv.merchant_wallet);
        want(constants.isEvmNetwork(network) ? merchantWallet.toLowerCase() === payout.toLowerCase() : merchantWallet === payout, "merchant_wallet is not the store's payout address");
        want(Math.abs(Number(inv.base_amount) - amount) < 0.005, `base_amount ${String(inv.base_amount)}, asked ${amount}`);
        want(inv.amount_currency === "USD" && Math.abs(Number(inv.requested_amount) - amount) < 0.005, "amount_currency/requested_amount not recorded");
        const units = BigInt(String(inv.pay_amount_units || "0"));
        want(units > 0n, "pay_amount_units is 0");
        want(constants.toTokenSmallestUnits(String(inv.pay_amount), Number(inv.token_decimals)) === units, `pay_amount ${String(inv.pay_amount)} and pay_amount_units ${units} disagree`);
        const expiresIn = Date.parse(String(inv.expires_at)) - Date.parse(String(inv.created_at));
        want(Math.abs(expiresIn - runtime.invoiceExpiryMinutes * 60_000) < 5_000, `expires ${Math.round(expiresIn / 60_000)} min after creation, window is ${runtime.invoiceExpiryMinutes} min`);
        const mode = String(inv.settlement_mode);
        want(mode === "router_split" || mode === "direct_p2p", `settlement_mode ${mode}`);
        // Facts that never change: these rails cannot carry the fee on-chain.
        const mustBeDirect = ["litecoin", "dogecoin", "tron"].includes(network) || ["ETH", "POL", "BNB"].includes(currency);
        want(!mustBeDirect || mode === "direct_p2p", `${key} must be paid directly (fee on the fee balance), got ${mode}`);
        if (mode === "router_split") {
          want(Number(inv.fee_percent) > 0, "a split invoice carries no fee");
          want(Math.abs(Number(inv.fee_amount) - (amount * Number(inv.fee_percent)) / 100) < 0.000002 + 1e-9, `fee_amount ${String(inv.fee_amount)} is not ${inv.fee_percent}% of ${amount}`);
          want(Boolean(String(inv.treasury_wallet || "")), "a split invoice has no treasury wallet");
          if (constants.isEvmNetwork(network)) {
            want(String(inv.router_address || "").toLowerCase() === runtime.routers[network].toLowerCase(), "router_address is not the configured router");
          }
        } else {
          want(Number(inv.fee_percent) === 0 && String(inv.fee_amount) === "0.00", "a direct invoice should carry no fee in the payment");
          want(inv.router_address === null, "a direct invoice names a router");
          if (unique.needsUniqueAmount({ network, settlementMode: "direct_p2p" })) {
            want(Number(inv.micro_offset) > 0, "a direct invoice matched by amount has no unique offset (micro_offset 0)");
          }
        }
        if (constants.isEvmNetwork(network)) want(Boolean(inv.created_block), "created_block is empty although the RPC answered");
        // A USDC/USDT invoice on an EVM network with a router and a treasury goes through the router.
        if (constants.isEvmNetwork(network) && (currency === "USDC" || currency === "USDT")) {
          const chain = await invoices.getPlatformChainConfig(network);
          const routerExpected = constants.isValidEvmAddress(chain.routerAddress) && invoices.isConfiguredNonPlaceholderEvmTreasury(chain.treasuryWallet) && chain.feePercent > 0;
          want(!routerExpected || mode === "router_split", `${key} should use the router (configured with a treasury and a fee) but is ${mode}`);
        }
        const payload = out.responsePayload as Row & { payment_instructions?: Row };
        want(payload.checkout_mode === "fixed" && payload.payment_url === `${appBase}/pay/${inv.id}`, "the create response is not a fixed invoice with its payment URL");
        want(payload.payment_instructions?.network === network && payload.payment_instructions?.pay_amount === inv.pay_amount, "payment_instructions differ from the stored invoice");
        if (problems.length) return { result: "FAIL", details: problems.join("\n") };
        created.set(key, inv);
        return `${inv.pay_amount} ${currency} (${mode}${mode === "router_split" ? `, fee ${inv.fee_percent}%` : ", fee on the fee balance"}), expires in ${runtime.invoiceExpiryMinutes} min.`;
      }
    );
  }

  // -------------------------------------------------------- customer choice
  let choiceId = "";
  await rec.run(
    {
      id: "db.customer-choice",
      area: AREA.create,
      proves: "An invoice without network and coin is created as the customer's choice, offering exactly the enabled rails the store has an address for (all 22 here), never the testnet.",
    },
    async () => {
      const out = await create({ amount: amountFor("base", "USDC"), order_id: nextOrder("choice") });
      const p = out.responsePayload as Row & { customer_choice?: { offered?: Array<{ network: string; currency: string }> } };
      const offered = (p.customer_choice?.offered ?? []).map((o) => `${o.network}:${o.currency}`);
      const expected = invoiceRail
        .candidateRails({})
        .filter((r) => runtimeConfig.isRailEnabledInConfig(runtime, r.network, r.currency))
        .map((r) => `${r.network}:${r.currency}`);
      const row = await loadInvoice(String(p.invoice_id));
      choiceId = String(p.invoice_id);
      const problems: string[] = [];
      if (p.checkout_mode !== "customer_selects_rail" || p.payment_instructions !== null) problems.push("not created as a customer-choice invoice");
      if (offered.join(",") !== expected.join(",")) problems.push(`offered ${offered.length} pairs, expected ${expected.length}: ${offered.join(", ")}`);
      if (offered.some((k) => k.startsWith("base_sepolia:"))) problems.push("the testnet is offered");
      if (!row || row.network !== null || row.currency !== null || Number(row.customer_rail) !== 1) problems.push("network/currency are not empty, or customer_rail is not 1");
      return problems.length ? { result: "FAIL", details: problems.join("\n") } : `${offered.length} pairs offered.`;
    }
  );
  await rec.run(
    {
      id: "db.customer-choice.api",
      area: AREA.create,
      proves: "Through the public invoice API the customer's choice is shown as not selected, a choice is stored and priced, and can be undone before payment.",
    },
    async () => {
      if (!choiceId) throw new SkipCheck("The customer-choice invoice was not created.");
      const ctx = { params: Promise.resolve({ invoice_id: choiceId }) };
      const get = await v1Invoice.GET(new Request(`${appBase}/api/v1/invoices/${choiceId}`), ctx);
      const got = (await get.json()) as Row;
      expect(get.status === 200 && got.network === null && got.rail_selected === false, `GET answered ${get.status} ${JSON.stringify(got).slice(0, 200)}`);
      const pick = created.has("base:USDC") ? { network: "base", currency: "USDC" } : { network: "tron", currency: "USDT" };
      const post = (body: Row) =>
        v1Invoice.POST(new Request(`${appBase}/api/v1/invoices/${choiceId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), {
          params: Promise.resolve({ invoice_id: choiceId }),
        });
      const sel = await post({ action: "select_rail", ...pick });
      const row = await loadInvoice(choiceId);
      expect(sel.status === 200 && row?.network === pick.network && row?.currency === pick.currency && BigInt(String(row?.pay_amount_units || "0")) > 0n, `select_rail answered ${sel.status}; stored ${String(row?.network)}:${String(row?.currency)}`);
      const reset = await post({ action: "reset_rail" });
      const after = await loadInvoice(choiceId);
      expect(reset.status === 200 && after?.network === null && Number(after?.base_amount) > 0, `reset_rail answered ${reset.status}; network ${String(after?.network)}`);
      return `Chose ${pick.network}:${pick.currency} (${String(row?.pay_amount)}), then went back to the choice.`;
    }
  );

  // -------------------------------------------------------------- settlement
  const directOrder = ["tron:USDT", "litecoin:LTC", "dogecoin:DOGE", "bitcoin:BTC", "tron:TRX", "base:ETH", "polygon:POL", "bsc:BNB", "arbitrum:ETH"];
  const directKey = directOrder.find((k) => created.get(k)?.settlement_mode === "direct_p2p");
  const routerKey = ["base:USDC", "polygon:USDC", "arbitrum:USDC", "bsc:USDC", "base:USDT", "solana:USDC"].find((k) => created.get(k)?.settlement_mode === "router_split");
  const settled: Array<{ key: string; id: string; tx: string }> = [];
  const settle = async (key: string) => {
    const inv = created.get(key)!;
    const row = (await loadInvoice(inv.id))!;
    const tx = randomTxHash(String(row.network));
    const out = await settlement.settleInvoiceAsPaid({
      invoice: row as unknown as Parameters<typeof settlement.settleInvoiceAsPaid>[0]["invoice"],
      txHash: tx,
      payerWallet: null,
      confirmations: runtime.confirmationsRequired[row.network as keyof typeof runtime.confirmationsRequired] ?? 1,
      metadataJson: (row.metadata_json as string | null) ?? null,
    });
    return { out, tx, row };
  };
  await rec.run(
    {
      id: "db.settle.direct",
      area: AREA.settle,
      proves: "Settling a direct-rail invoice marks it paid and records the platform fee on the fee balance (one accrual of base_amount x fee%).",
    },
    async () => {
      if (!directKey) throw new SkipCheck("No direct-rail invoice was created.");
      const { out, tx, row } = await settle(directKey);
      settled.push({ key: directKey, id: String(row.id), tx });
      const after = await loadInvoice(String(row.id));
      const ledger = await ledgerFor(String(row.id));
      const expected = Math.round(Number(row.base_amount) * fee * 10_000) / 1_000_000;
      const problems: string[] = [];
      if (out.outcome !== "settled") problems.push(`outcome ${out.outcome}`);
      if (after?.status !== "paid" || !after?.paid_at || after?.tx_hash !== tx) problems.push("not stored as paid with the transaction");
      const accruals = ledger.filter((l) => l.kind === "accrual");
      if (accruals.length !== 1 || Math.abs(Number(accruals[0].amount_usd) - expected) > 0.000001) {
        problems.push(`fee ledger ${JSON.stringify(ledger)}; expected one accrual of ${expected}`);
      }
      return problems.length ? { result: "FAIL", details: problems.join("\n") } : `${directKey}: paid, $${expected.toFixed(6)} recorded as owed (${fee}%).`;
    }
  );
  await rec.run(
    { id: "db.settle.router", area: AREA.settle, proves: "Settling a router-rail invoice marks it paid and records nothing on the fee balance (the fee was taken on-chain)." },
    async () => {
      if (!routerKey) throw new SkipCheck("No router-rail invoice was created (no router or treasury configured).");
      const { out, tx, row } = await settle(routerKey);
      settled.push({ key: routerKey, id: String(row.id), tx });
      const after = await loadInvoice(String(row.id));
      const ledger = await ledgerFor(String(row.id));
      const ok = out.outcome === "settled" && after?.status === "paid" && ledger.length === 0;
      return ok ? `${routerKey}: paid, nothing owed.` : { result: "FAIL", details: `outcome ${out.outcome}; status ${String(after?.status)}; ledger ${JSON.stringify(ledger)}` };
    }
  );
  await rec.run(
    { id: "db.settle.once", area: AREA.settle, proves: "Settling the same invoice again changes nothing, and the same transaction cannot pay a second invoice." },
    async () => {
      const first = settled[0];
      if (!first) throw new SkipCheck("No invoice was settled.");
      const row = (await loadInvoice(first.id))!;
      const again = await settlement.settleInvoiceAsPaid({
        invoice: row as unknown as Parameters<typeof settlement.settleInvoiceAsPaid>[0]["invoice"],
        txHash: first.tx,
        payerWallet: null,
        confirmations: 1,
        metadataJson: null,
      });
      const ledger = await ledgerFor(first.id);
      const other = [...created.entries()].find(([k, v]) => k.split(":")[0] === first.key.split(":")[0] && v.id !== first.id && !settled.some((s) => s.id === v.id));
      let reuse = "no second invoice on that network to try";
      if (other) {
        const otherRow = (await loadInvoice(other[1].id))!;
        const replay = await settlement.settleInvoiceAsPaid({
          invoice: otherRow as unknown as Parameters<typeof settlement.settleInvoiceAsPaid>[0]["invoice"],
          txHash: first.tx,
          payerWallet: null,
          confirmations: 1,
          metadataJson: null,
        });
        expect(replay.outcome === "tx_already_used", `the same transaction on ${other[0]} gave ${replay.outcome}`);
        reuse = `the same transaction on ${other[0]}: tx_already_used`;
      }
      expect(again.outcome === "already_paid", `settling again gave ${again.outcome}`);
      expect(ledger.filter((l) => l.kind === "accrual").length <= 1, "the fee was recorded twice");
      return `again: already_paid; ${reuse}.`;
    }
  );

  // ----------------------------------------------------------------- webhooks
  await drain();
  await rec.run(
    {
      id: "db.webhook.delivery",
      area: AREA.webhook,
      proves: "Each settlement sends one invoice.paid webhook to the store's URL: X-Payvify-Signature is HMAC-SHA256 of the raw body with the store's secret, event and delivery headers match, the body has every documented field in order, and the delivery is logged.",
    },
    async () => {
      if (!settled.length) throw new SkipCheck("No invoice was settled.");
      const problems: string[] = [];
      for (const s of settled) {
        const got = receiver.deliveries.filter((d) => d.rawBody.includes(`"invoice_id":"${s.id}"`));
        if (got.length !== 1) {
          problems.push(`${s.key}: ${got.length} deliveries received, expected 1`);
          continue;
        }
        const d = got[0];
        const inspection = inspectWebhookDelivery(d, { secret: account.webhookSecret, event: "invoice.paid", invoiceId: s.id });
        for (const p of inspection.problems) problems.push(`${s.key}: ${p}`);
        const row = (await exec<Row>("SELECT * FROM webhook_logs WHERE invoice_id = $1 ORDER BY created_at ASC", [s.id]))[0];
        if (!row) problems.push(`${s.key}: no webhook_logs row`);
        else {
          if (row.id !== d.headers["x-payvify-delivery"]) problems.push(`${s.key}: X-Payvify-Delivery ${d.headers["x-payvify-delivery"]} is not the log row ${String(row.id)}`);
          if (Number(row.success) !== 1 || Number(row.http_status) !== 200 || Number(row.attempt_number) !== 1) problems.push(`${s.key}: log row success ${String(row.success)}, status ${String(row.http_status)}, attempt ${String(row.attempt_number)}`);
          if (row.signature !== d.headers["x-payvify-signature"]) problems.push(`${s.key}: the logged signature differs from the one sent`);
          if (row.target_url !== receiver.url) problems.push(`${s.key}: sent to ${String(row.target_url)}`);
        }
        const payload = inspection.payload;
        const inv = await loadInvoice(s.id);
        if (payload && inv) {
          if (payload.base_amount !== Number(inv.base_amount) || payload.pay_amount !== inv.pay_amount || payload.tx_hash !== inv.tx_hash || payload.settlement_mode !== inv.settlement_mode) {
            problems.push(`${s.key}: body amounts or transaction differ from the invoice`);
          }
        }
      }
      return problems.length ? { result: "FAIL", details: problems.join("\n") } : `${settled.length} deliveries verified (signature, headers, body, log).`;
    }
  );
  await rec.run(
    {
      id: "db.webhook.retry",
      area: AREA.webhook,
      proves: "A failed delivery is logged as failed with the next attempt number and a new delivery id, and a later resend of the same event succeeds; attempts are capped at 5.",
    },
    async () => {
      const s = settled[settled.length - 1];
      if (!s) throw new SkipCheck("No invoice was settled.");
      expect(webhooks.WEBHOOK_MAX_ATTEMPTS === 5, `WEBHOOK_MAX_ATTEMPTS is ${webhooks.WEBHOOK_MAX_ATTEMPTS}, the documented total is 5`);
      receiver.setResponder(() => ({ status: 500, body: "{\"error\":\"verify\"}" }));
      const failed = await webhooks.dispatchInvoiceWebhook(s.id);
      receiver.setResponder(() => ({ status: 200, body: "{\"received\":true}" }));
      const ok = await webhooks.dispatchInvoiceWebhook(s.id);
      await drain();
      const logs = await exec<Row>("SELECT id, success, http_status, attempt_number FROM webhook_logs WHERE invoice_id = $1 ORDER BY attempt_number", [s.id]);
      const problems: string[] = [];
      if (!failed.dispatched || failed.success || failed.httpStatus !== 500 || failed.eventAttempt !== 2) problems.push(`failing resend: ${JSON.stringify({ ...failed, logId: undefined })}`);
      if (!ok.dispatched || !ok.success || ok.eventAttempt !== 3) problems.push(`next resend: ${JSON.stringify({ ...ok, logId: undefined })}`);
      if (logs.length !== 3 || logs.map((l) => Number(l.attempt_number)).join(",") !== "1,2,3" || Number(logs[1]?.success) !== 0) problems.push(`log rows: ${JSON.stringify(logs.map((l) => ({ a: l.attempt_number, s: l.success, h: l.http_status })))}`);
      if (new Set(logs.map((l) => l.id)).size !== logs.length) problems.push("a delivery id was reused");
      return problems.length ? { result: "FAIL", details: problems.join("\n") } : "attempt 2 failed (HTTP 500) and was logged; attempt 3 succeeded; each with its own delivery id.";
    }
  );
  await rec.run(
    {
      id: "db.webhook.fee-settlement",
      area: AREA.webhook,
      proves: "A fee-balance payment is paid into the platform's address, credits the balance, and is never sent to the store's webhook.",
    },
    async () => {
      const options = await invoices.listFeeSettlementOptions();
      if (!options.length) throw new SkipCheck("No network has a valid platform address for fee payments.");
      const opt = options[0];
      const before = receiver.deliveries.length;
      const out = await create({ amount: 2, network: opt.network, currency: opt.currencies[0], order_id: `FEE-${account.tag}`, description: "Payvify fee balance" }, { feeSettlement: true });
      const row = (await loadInvoice(out.invoice.id))!;
      expect(row.kind === "fee_settlement" && Number(row.fee_percent) === 0 && row.callback_url === null, `kind ${String(row.kind)}, fee ${String(row.fee_percent)}, callback ${String(row.callback_url)}`);
      const s = await settlement.settleInvoiceAsPaid({
        invoice: row as unknown as Parameters<typeof settlement.settleInvoiceAsPaid>[0]["invoice"],
        txHash: randomTxHash(String(row.network)),
        payerWallet: null,
        confirmations: 1,
        metadataJson: null,
      });
      await drain();
      const ledger = await ledgerFor(out.invoice.id);
      const direct = await webhooks.dispatchInvoiceWebhook(out.invoice.id);
      const problems: string[] = [];
      if (s.outcome !== "settled") problems.push(`outcome ${s.outcome}`);
      if (ledger.length !== 1 || ledger[0].kind !== "payment" || Number(ledger[0].amount_usd) !== -Number(row.base_amount)) problems.push(`ledger ${JSON.stringify(ledger)}`);
      if (receiver.deliveries.length !== before) problems.push("a webhook was delivered for the fee payment");
      if (direct.dispatched) problems.push("a manual resend of the fee payment was dispatched");
      return problems.length ? { result: "FAIL", details: problems.join("\n") } : `${opt.network} ${opt.currencies[0]}: credited $${Number(row.base_amount).toFixed(2)}, no webhook.`;
    }
  );

  // ------------------------------------------------------------- fee balance
  const v1Post = async (body: unknown, opts: { key?: string | null; ip?: string; rawBody?: string } = {}) => {
    const headers: Record<string, string> = { "Content-Type": "application/json", "x-forwarded-for": opts.ip ?? "192.0.2.10", "user-agent": "payvify-verify" };
    if (opts.key !== null) headers["x-payvify-key"] = opts.key ?? account.apiKey;
    const res = await v1Create.POST(new Request(`${appBase}/api/v1/invoices`, { method: "POST", headers, body: opts.rawBody ?? JSON.stringify(body) }));
    let data: Row = {};
    try {
      data = (await res.json()) as Row;
    } catch {
      data = {};
    }
    const id = String(data.invoice_id ?? "");
    if (id && !createdIds.includes(id)) createdIds.push(id);
    return { status: res.status, data, headers: res.headers };
  };
  await rec.run(
    {
      id: "db.fee-balance.limit",
      area: AREA.settle,
      proves: `At the account's fee balance limit (its own, else the platform default; $${feeLedger.FEE_BALANCE_LIMIT_USD} unless changed) a direct rail is refused with FEE_BALANCE_DUE (also through the API), while a router rail still works; paying the balance re-opens it.`,
    },
    async () => {
      if (!directKey) throw new SkipCheck("No direct-rail invoice could be created to test with.");
      const [network, currency] = directKey.split(":");
      // The raw sum: a credit (an earlier fee payment) can make it negative, which the shown balance hides.
      const rawSum = async () =>
        Number((await exec<{ s: string }>("SELECT COALESCE(SUM(amount_usd), 0)::text AS s FROM fee_ledger WHERE user_id = $1", [account.userId]))[0]?.s ?? 0);
      const limitUsd = (await feeStore.getFeeBalanceLimitForUser(account.userId)).limitUsd;
      const top = Math.round((limitUsd - (await rawSum()) + 0.01) * 100) / 100;
      await feeStore.recordFeeAdjustment({ userId: account.userId, amountUsd: top, note: "verify: reach the limit" });
      const blocked = await feeStore.getFeeBalanceForUser(account.userId);
      expect(blocked.blocked, `balance ${blocked.balanceUsd} is not blocked`);
      let refusal = "";
      try {
        await create({ amount: amountFor(network, currency), network, currency, order_id: nextOrder("feedue") });
      } catch (err) {
        refusal = err instanceof feeLedger.FeeBalanceDueError ? err.code : `other: ${describeError(err)}`;
      }
      expect(refusal === "FEE_BALANCE_DUE", `a direct ${directKey} invoice was not refused with FEE_BALANCE_DUE (${refusal || "created"})`);
      const api = await v1Post({ amount: amountFor(network, currency), network, currency, order_id: nextOrder("feedue-api") });
      expect(api.status === 400 && api.data.code === "FEE_BALANCE_DUE", `the API answered ${api.status} ${JSON.stringify(api.data).slice(0, 160)}`);
      let routerNote = "no router rail to compare";
      if (routerKey) {
        const [rn, rc] = routerKey.split(":");
        const ok = await create({ amount: amountFor(rn, rc), network: rn, currency: rc, order_id: nextOrder("feedue-router") });
        expect(ok.invoice.settlement_mode === "router_split", `a ${routerKey} invoice was not created through the router while the balance is due`);
        routerNote = `${routerKey} still created`;
      }
      await feeStore.recordFeeAdjustment({ userId: account.userId, amountUsd: -(await rawSum()), note: "verify: pay off" });
      const reopened = await create({ amount: amountFor(network, currency), network, currency, order_id: nextOrder("feepaid") });
      expect(reopened.invoice.status === "pending", "the direct rail did not re-open after the balance was cleared");
      return `${directKey} refused at $${blocked.balanceUsd.toFixed(2)} (API 400 FEE_BALANCE_DUE); ${routerNote}; re-opened at $0.00.`;
    }
  );

  // ------------------------------------------------------------- rail controls
  const pausedKey = ["tron:USDT", "polygon:USDT", "base:USDC"].find((k) => created.has(k)) ?? [...created.keys()][0];
  await rec.run(
    {
      id: "db.rails.coin-paused",
      area: AREA.rails,
      proves: "A coin the operator pauses is refused with COIN_PAUSED (HTTP 503 through the API) and is no longer offered to customers; other coins are unaffected.",
    },
    async () => {
      if (!pausedKey) throw new SkipCheck("No rail could be created to test with.");
      const [network, currency] = pausedKey.split(":");
      await setSetting("disabled_rails_json", JSON.stringify([pausedKey]));
      try {
        let code = "";
        try {
          await create({ amount: amountFor(network, currency), network, currency, order_id: nextOrder("paused") });
        } catch (err) {
          code = err instanceof invoices.CheckoutPausedError ? err.code : `other: ${describeError(err)}`;
        }
        expect(code === "COIN_PAUSED", `a paused ${pausedKey} invoice gave ${code || "an invoice"}`);
        const api = await v1Post({ amount: amountFor(network, currency), network, currency, order_id: nextOrder("paused-api") });
        expect(api.status === 503 && api.data.code === "COIN_PAUSED", `the API answered ${api.status} ${JSON.stringify(api.data).slice(0, 160)}`);
        const choice = await create({ amount: amountFor("base", "USDC"), order_id: nextOrder("paused-choice") });
        const offered = ((choice.responsePayload as Row & { customer_choice?: { offered?: Array<{ network: string; currency: string }> } }).customer_choice?.offered ?? []).map((o) => `${o.network}:${o.currency}`);
        expect(!offered.includes(pausedKey), `${pausedKey} is still offered to customers`);
        const otherKey = [...created.keys()].find((k) => k !== pausedKey && k.split(":")[1] === "USDC");
        if (otherKey) {
          const [on, oc] = otherKey.split(":");
          await create({ amount: amountFor(on, oc), network: on, currency: oc, order_id: nextOrder("not-paused") });
        }
        return `${pausedKey}: COIN_PAUSED (API 503), not offered; ${otherKey ?? "other rails"} unaffected.`;
      } finally {
        await setSetting("disabled_rails_json", null);
      }
    }
  );
  await rec.run(
    {
      id: "db.rails.limits",
      area: AREA.rails,
      proves: "A per-coin minimum and maximum refuse amounts outside them with AMOUNT_BELOW_RAIL_MINIMUM / AMOUNT_ABOVE_RAIL_MAXIMUM (HTTP 400 through the API) and accept amounts inside.",
    },
    async () => {
      if (!pausedKey) throw new SkipCheck("No rail could be created to test with.");
      const [network, currency] = pausedKey.split(":");
      const g = runtime.minInvoiceUsd;
      const limit = { minUsd: Math.round((g + 10) * 100) / 100, maxUsd: Math.round((g + 20) * 100) / 100 };
      await setSetting("rail_limits_json", JSON.stringify({ [pausedKey]: limit }));
      try {
        const attempt = async (amount: number) => {
          try {
            await create({ amount, network, currency, order_id: nextOrder(`limit-${amount}`) });
            return "created";
          } catch (err) {
            return err instanceof invoices.InvoiceLimitError ? err.code : `other: ${describeError(err)}`;
          }
        };
        const below = await attempt(Math.round((g + 5) * 100) / 100);
        const above = await attempt(Math.round((g + 25) * 100) / 100);
        const inside = await attempt(Math.round((g + 15) * 100) / 100);
        const api = await v1Post({ amount: Math.round((g + 5) * 100) / 100, network, currency, order_id: nextOrder("limit-api") });
        const problems: string[] = [];
        if (below !== "AMOUNT_BELOW_RAIL_MINIMUM") problems.push(`below the minimum: ${below}`);
        if (above !== "AMOUNT_ABOVE_RAIL_MAXIMUM") problems.push(`above the maximum: ${above}`);
        if (inside !== "created") problems.push(`inside the limits: ${inside}`);
        if (api.status !== 400 || api.data.code !== "AMOUNT_BELOW_RAIL_MINIMUM") problems.push(`API: ${api.status} ${JSON.stringify(api.data).slice(0, 160)}`);
        return problems.length ? { result: "FAIL", details: problems.join("\n") } : `${pausedKey} limited to $${limit.minUsd}-$${limit.maxUsd}: below and above refused with their codes, inside accepted.`;
      } finally {
        await setSetting("rail_limits_json", null);
      }
    }
  );

  // ------------------------------------------------------------- idempotency
  await rec.run(
    {
      id: "db.idempotent.create",
      area: AREA.idem,
      proves: "Creating the same order twice (same amount, coin and network, or the same customer-choice limits) returns the open invoice instead of a second one; a different amount makes a new one.",
    },
    async () => {
      const key = created.has("base:USDC") ? "base:USDC" : pausedKey;
      if (!key) throw new SkipCheck("No rail could be created to test with.");
      const [network, currency] = key.split(":");
      const order = nextOrder("idem");
      const amount = amountFor(network, currency);
      const a = await create({ amount, network, currency, order_id: order }, { reuseOpenOrderInvoice: true });
      const b = await create({ amount, network, currency, order_id: order }, { reuseOpenOrderInvoice: true });
      const c = await create({ amount: amount + 1, network, currency, order_id: order }, { reuseOpenOrderInvoice: true });
      const choiceOrder = nextOrder("idem-choice");
      const d = await create({ amount, order_id: choiceOrder }, { reuseOpenOrderInvoice: true });
      const e = await create({ amount, order_id: choiceOrder }, { reuseOpenOrderInvoice: true });
      const problems: string[] = [];
      if (a.reused || !b.reused || a.invoice.id !== b.invoice.id) problems.push(`fixed: first reused=${a.reused}, second reused=${b.reused}, same id ${a.invoice.id === b.invoice.id}`);
      if (c.reused || c.invoice.id === a.invoice.id) problems.push("a different amount reused the invoice");
      const did = String((d.responsePayload as Row).invoice_id);
      const eid = String((e.responsePayload as Row).invoice_id);
      if (d.reused || !e.reused || did !== eid) problems.push(`customer choice: reused=${e.reused}, same id ${did === eid}`);
      return problems.length ? { result: "FAIL", details: problems.join("\n") } : `${key} and the customer's choice each reused; a new amount made a new invoice.`;
    }
  );
  await rec.run(
    {
      id: "db.idempotent.api",
      area: AREA.idem,
      proves: "POST /api/v1/invoices with the store's key creates the invoice (201) and answers the same invoice with 200 when the request is repeated.",
    },
    async () => {
      const key = created.has("base:USDC") ? "base:USDC" : pausedKey;
      if (!key) throw new SkipCheck("No rail could be created to test with.");
      const [network, currency] = key.split(":");
      const body = { amount: amountFor(network, currency), network, currency, order_id: nextOrder("api-idem") };
      const first = await v1Post(body);
      const second = await v1Post(body);
      expect(first.status === 201 && typeof first.data.invoice_id === "string", `first request: ${first.status} ${JSON.stringify(first.data).slice(0, 160)}`);
      expect(second.status === 200 && second.data.invoice_id === first.data.invoice_id, `repeat: ${second.status}, same invoice ${second.data.invoice_id === first.data.invoice_id}`);
      expect(first.data.payment_url === `${appBase}/pay/${String(first.data.invoice_id)}`, "payment_url is not the hosted checkout");
      return `201 then 200 for ${String(first.data.invoice_id)}.`;
    }
  );

  // ---------------------------------------------------------------- public API
  await rec.run(
    {
      id: "db.api.auth",
      area: AREA.api,
      proves: "POST /api/v1/invoices answers 401 without a key, with a malformed key and with an unknown key (logged as a security event), and 403 when the store's owner is suspended.",
    },
    async () => {
      const body = { amount: 25, network: "base", currency: "USDC", order_id: nextOrder("auth") };
      const none = await v1Post(body, { key: null });
      const malformed = await v1Post(body, { key: "pvf_test_abc" });
      const unknown = await v1Post(body, { key: `pvf_live_${randomBytes(24).toString("hex")}` });
      const logged = await exec<Row>("SELECT 1 FROM security_logs WHERE event_type = 'INVALID_MERCHANT_API_KEY' LIMIT 1");
      await exec("UPDATE users SET status = 'banned' WHERE id = $1", [account.userId]);
      let suspended: { status: number; data: Row };
      try {
        suspended = await v1Post(body);
      } finally {
        await exec("UPDATE users SET status = 'active' WHERE id = $1", [account.userId]);
      }
      const problems: string[] = [];
      if (none.status !== 401) problems.push(`no key: ${none.status}`);
      if (malformed.status !== 401) problems.push(`malformed key: ${malformed.status}`);
      if (unknown.status !== 401) problems.push(`unknown key: ${unknown.status}`);
      if (!logged.length) problems.push("the unknown key was not written to the security log");
      if (suspended.status !== 403) problems.push(`suspended owner: ${suspended.status}`);
      return problems.length ? { result: "FAIL", details: problems.join("\n") } : "401, 401, 401 (logged), 403.";
    }
  );
  await rec.run(
    {
      id: "db.api.validation",
      area: AREA.api,
      proves: "POST /api/v1/invoices answers 400 for invalid JSON, an amount that is not a number, a coin its network does not carry and (on payvify.io) the testnet.",
    },
    async () => {
      const badJson = await v1Post(null, { rawBody: "{not json" });
      const badAmount = await v1Post({ amount: "25", network: "base", currency: "USDC", order_id: nextOrder("v") });
      const badPair = await v1Post({ amount: 25, network: "polygon", currency: "EURC", order_id: nextOrder("v") });
      const testnetOn = process.env.NEXT_PUBLIC_ENABLE_TESTNET === "true";
      const testnet = await v1Post({ amount: 25, network: "base_sepolia", currency: "USDC", order_id: nextOrder("v") });
      const problems: string[] = [];
      if (badJson.status !== 400 || badJson.data.error !== "Invalid JSON payload.") problems.push(`invalid JSON: ${badJson.status} ${JSON.stringify(badJson.data)}`);
      if (badAmount.status !== 400 || !(badAmount.data.issues as Row | undefined)?.amount) problems.push(`string amount: ${badAmount.status} ${JSON.stringify(badAmount.data).slice(0, 160)}`);
      if (badPair.status !== 400 || !(badPair.data.issues as Row | undefined)?.currency) problems.push(`EURC on Polygon: ${badPair.status} ${JSON.stringify(badPair.data).slice(0, 160)}`);
      // Refused either as a testnet (400) or, when Base Sepolia is switched off, as a paused network (503).
      const testnetRefused =
        (testnet.status === 400 && /testnet/i.test(String(testnet.data.error))) || (testnet.status === 503 && testnet.data.code === "CHAIN_PAUSED");
      if (!testnetOn && !testnetRefused) problems.push(`testnet: ${testnet.status} ${JSON.stringify(testnet.data).slice(0, 160)}`);
      return problems.length
        ? { result: "FAIL", details: problems.join("\n") }
        : `400 for each${testnetOn ? " (testnet check skipped: NEXT_PUBLIC_ENABLE_TESTNET is true locally)" : ", testnet refused"}.`;
    }
  );
  await rec.run(
    { id: "db.api.rate-limit", area: AREA.api, proves: "POST /api/v1/invoices answers 429 with Retry-After once a client passes 120 requests a minute." },
    async () => {
      const ip = "192.0.2.77";
      const resolved = security.extractClientIp(new Headers({ "x-forwarded-for": ip }));
      await exec("INSERT INTO rate_limits (key, count, reset_at) VALUES ($1, 120, $2) ON CONFLICT (key) DO UPDATE SET count = 120, reset_at = EXCLUDED.reset_at", [`api_v1_inv:${resolved}`, Date.now() + 60_000]);
      const res = await v1Post({ amount: 25, network: "base", currency: "USDC", order_id: nextOrder("rl") }, { ip });
      expect(res.status === 429 && Number(res.headers.get("retry-after")) > 0, `answered ${res.status}, Retry-After ${res.headers.get("retry-after")}`);
      return `429, Retry-After ${res.headers.get("retry-after")} s.`;
    }
  );
}

main().catch(async (err) => {
  if (watchdogTripped) return;
  console.error(describeError(err));
  rec.record({ id: "db.crash", area: AREA.harness, proves: "The database suite ran to the end." }, "FAIL", describeError(err));
  const h = harnessRef as VerifyHarness | null;
  if (h) {
    await h.watchdog.stop().catch(() => undefined);
    await h.client.query("ROLLBACK").catch(() => undefined);
    await h.client.end().catch(() => undefined);
  }
  rec.finish();
});
