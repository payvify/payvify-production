import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FEE_BALANCE_LIMIT_MAX_USD,
  FEE_BALANCE_LIMIT_MIN_USD,
  FEE_BALANCE_LIMIT_SETTING_KEY,
  FEE_BALANCE_LIMIT_USD,
  FEE_BALANCE_MIN_PAYMENT_USD,
  FEE_LEDGER_KIND_LABELS,
  clampFeeBalanceLimit,
  describeFeeBalance,
  feeBalanceDueMessage,
  feeBalanceDuePayerMessage,
  feeBalanceRailGroups,
  feeLedgerKindRefersToPayment,
  formatFeeBalanceUsd,
  isFeeUncollectableRail,
  isSameWallet,
  owedFeePercentIfUncollected,
  requiresProvenOwnPayment,
  resolveFeeBalanceLimit,
  roundUsd,
} from "../src/lib/fee-ledger";
import {
  buildSolanaPaymentTransaction,
  solanaPaymentHasSplit,
} from "../src/lib/solana-payment-tx";

test("the balance pauses fee-less rails exactly at the limit", () => {
  assert.equal(FEE_BALANCE_LIMIT_USD, 5);
  assert.deepEqual(describeFeeBalance(0), { balanceUsd: 0, limitUsd: 5, blocked: false, payable: false });
  assert.equal(describeFeeBalance(4.994).blocked, false);
  assert.equal(describeFeeBalance(4.996).blocked, true, "rounds to $5.00");
  assert.equal(describeFeeBalance(5).blocked, true);
  assert.equal(describeFeeBalance(0.99).payable, false);
  assert.equal(describeFeeBalance(1).payable, true);
});

/**
 * PostgreSQL's ROUND(numeric, 2) on a ledger sum as the database returns it
 * (NUMERIC(18,6) as text), in exact integer arithmetic: half a cent rounds
 * away from zero. The reference for the SQL counts (FEE_BALANCES_SQL).
 */
function pgRoundToCents(text: string): number {
  const m = /^(-?)(\d+)(?:\.(\d{1,6}))?$/.exec(text);
  assert.ok(m, text);
  const micros = BigInt(m[2]) * 1_000_000n + BigInt((m[3] ?? "").padEnd(6, "0"));
  const cents = (micros + 5_000n) / 10_000n;
  return Number(m[1] && cents !== 0n ? -cents : cents) / 100;
}

/** A sum in micro-dollars as PostgreSQL prints NUMERIC(18,6): "9.995000", "-0.370000". */
function ledgerText(micros: bigint): string {
  const sign = micros < 0n ? "-" : "";
  const abs = micros < 0n ? -micros : micros;
  return `${sign}${abs / 1_000_000n}.${String(abs % 1_000_000n).padStart(6, "0")}`;
}

test("rounding: the gate rounds a ledger sum to the cent exactly as the SQL counts do", () => {
  // The case that disagreed: 9.995 * 100 is 999.4999999999999 in binary.
  assert.equal(roundUsd(9.995), 10);
  assert.deepEqual(describeFeeBalance(9.995, 10), { balanceUsd: 10, limitUsd: 10, blocked: true, payable: true });
  assert.equal(describeFeeBalance(Number("9.995000"), 10).blocked, true, "as the ledger sum arrives from the database");
  assert.equal(describeFeeBalance(9.994999, 10).blocked, false);
  // Half a cent goes away from zero, as ROUND(numeric, 2) does; never a negative zero.
  assert.equal(roundUsd(1.005), 1.01);
  assert.equal(roundUsd(-2.345), -2.35);
  assert.equal(roundUsd(0.004999), 0);
  assert.ok(Object.is(roundUsd(-0.000001), 0));
  assert.equal(roundUsd(Number.NaN), 0);
  // The rounding the gate already had is unchanged.
  assert.equal(roundUsd(4.996), 5);
  assert.equal(roundUsd(4.994), 4.99);
  assert.equal(roundUsd(4.995), 5);
  assert.equal(roundUsd(0.1 + 0.2), 0.3);

  // Every limit an operator can pick, sums around it: the gate and the SQL
  // count (ROUND(SUM(amount_usd), 2) >= limit) give the same answer.
  const limits = [1, 1.01, 5, 9, 10, 12.34, 33, 35, 37.5, 40, 99.99, 250, 1000, 4321.09, 100000];
  const offsets = [-10_000n, -5_001n, -5_000n, -4_999n, -1n, 0n, 1n, 4_999n, 5_000n, 5_001n];
  for (const limit of limits) {
    const limitMicros = BigInt(Math.round(limit * 100)) * 10_000n;
    for (const offset of offsets) {
      const text = ledgerText(limitMicros + offset);
      const sql = pgRoundToCents(text);
      const gate = describeFeeBalance(Number(text), limit);
      assert.equal(gate.balanceUsd, Math.max(0, sql), `${text} rounds to ${sql}`);
      assert.equal(gate.blocked, sql >= limit, `${text} at a ${limit} limit`);
    }
  }
  // And every half cent from $0 to $50, the range most limits sit in.
  for (let cents = 0n; cents <= 5_000n; cents++) {
    const text = ledgerText(cents * 10_000n + 5_000n);
    assert.equal(roundUsd(Number(text)), pgRoundToCents(text), text);
  }
});

test("an overpaid balance shows as zero, not as a negative amount owed", () => {
  const state = describeFeeBalance(-0.37);
  assert.equal(state.balanceUsd, 0);
  assert.equal(state.blocked, false);
});

test("a fee is owed only when one was due and was not collected", () => {
  const base = { kind: "payment" as const, platformFeePercent: 0.5, merchantIsTreasury: false };
  assert.equal(owedFeePercentIfUncollected(base), 0.5);
  // The platform's own store is paid straight into the treasury.
  assert.equal(owedFeePercentIfUncollected({ ...base, merchantIsTreasury: true }), 0);
  // Promotional period with no fee.
  assert.equal(owedFeePercentIfUncollected({ ...base, platformFeePercent: 0 }), 0);
  // Paying the balance does not itself add to the balance.
  assert.equal(owedFeePercentIfUncollected({ ...base, kind: "fee_settlement" }), 0);
  assert.equal(owedFeePercentIfUncollected({ ...base, platformFeePercent: Number.NaN }), 0);
});

test("which rails cannot take the fee on-chain", () => {
  const rail = (network: string, family: "evm" | "solana" | "bitcoin" | "tron", resolvedMode: "router_split" | "direct_p2p") =>
    isFeeUncollectableRail({ network, family, resolvedMode });
  // Bitcoin, in both modes: the split-output mode asks for a fee output, but a
  // QR code or exchange payment of the whole amount is accepted without it.
  assert.equal(rail("bitcoin", "bitcoin", "direct_p2p"), true);
  assert.equal(rail("bitcoin", "bitcoin", "router_split"), true);
  // Litecoin, Dogecoin and TRON are always paid directly.
  assert.equal(rail("litecoin", "bitcoin", "direct_p2p"), true);
  assert.equal(rail("litecoin", "bitcoin", "router_split"), true);
  assert.equal(rail("dogecoin", "bitcoin", "router_split"), true);
  assert.equal(rail("tron", "tron", "direct_p2p"), true);
  assert.equal(rail("tron", "tron", "router_split"), true);
  // EVM through the router, or a direct transfer.
  assert.equal(rail("base", "evm", "direct_p2p"), true);
  assert.equal(rail("base", "evm", "router_split"), false);
  // Solana with a treasury splits the payment; without one it goes direct.
  assert.equal(rail("solana", "solana", "router_split"), false);
  assert.equal(rail("solana", "solana", "direct_p2p"), true);
});

test("ledger kinds, surcharges included, have names for the merchant", () => {
  assert.deepEqual(Object.keys(FEE_LEDGER_KIND_LABELS).sort(), ["accrual", "adjustment", "payment", "surcharge"]);
  for (const label of Object.values(FEE_LEDGER_KIND_LABELS)) {
    assert.match(label, /^[A-Z][a-z]/, "sentence case");
  }
  assert.equal(feeLedgerKindRefersToPayment("accrual"), true);
  assert.equal(feeLedgerKindRefersToPayment("surcharge"), true);
  assert.equal(feeLedgerKindRefersToPayment("payment"), false);
  assert.equal(feeLedgerKindRefersToPayment("adjustment"), false);
});

test("the notice names the paused methods truthfully for the platform's setup", () => {
  const plain = feeBalanceRailGroups({ bitcoin: false, solana: true });
  assert.deepEqual(plain.paused, [
    "Bitcoin",
    "Litecoin",
    "Dogecoin",
    "TRON (USDT and TRX)",
    "ETH, POL and BNB",
    "Any coin sent by direct transfer",
  ]);
  assert.deepEqual(plain.unaffected, ["USDC and USDT through the Payvify router", "Solana"]);

  // The split-output mode does not keep Bitcoin open: the fee output is not enforced.
  const splitBitcoin = feeBalanceRailGroups({ bitcoin: true, solana: true });
  assert.deepEqual(splitBitcoin, plain);
  assert.ok(splitBitcoin.paused.includes("Bitcoin"));
  assert.equal(splitBitcoin.unaffected.some((t) => /Bitcoin/.test(t)), false);
  assert.deepEqual(feeBalanceRailGroups({ solana: true }), plain, "the Bitcoin flag may be left out");

  const noSolanaTreasury = feeBalanceRailGroups({ bitcoin: false, solana: false });
  assert.ok(noSolanaTreasury.paused.includes("Solana"));
  assert.equal(noSolanaTreasury.unaffected.includes("Solana"), false);
  for (const text of [...noSolanaTreasury.paused, ...noSolanaTreasury.unaffected]) {
    assert.doesNotMatch(text, /testnet|audited/i);
  }
});

test("only a fee balance payment, paid into the platform's shared address, needs a provably own payment", () => {
  assert.equal(requiresProvenOwnPayment({ kind: "fee_settlement" }), true);
  assert.equal(requiresProvenOwnPayment({ kind: "payment" }), false);
  assert.equal(requiresProvenOwnPayment({ kind: null }), false);
  assert.equal(requiresProvenOwnPayment({}), false, "rows from before the kind column");
});

test("wallet comparison follows each network's address rules", () => {
  assert.equal(isSameWallet("base", "0x57E21B318a999fd055fd7419187f6420cf291b6b", "0x57e21b318a999FD055Fd7419187F6420cf291b6B"), true);
  assert.equal(isSameWallet("bitcoin", "BC1QYYXQE4EXAMPLE", "bc1qyyxqe4example"), true);
  assert.equal(isSameWallet("bitcoin", "1BoatSLRHtKNngkdXEeobR76b53LETtpyT", "1boatslrhtknngkdxeeobr76b53lettpyt"), false);
  assert.equal(isSameWallet("solana", "45175C38TCabc", "45175c38tcabc"), false);
  assert.equal(isSameWallet("base", "", ""), false, "two unset wallets are not the same wallet");
});

test("the message names the rail, the balance and the limit", () => {
  const btc = feeBalanceDueMessage({ network: "bitcoin", balanceUsd: 5.12 });
  assert.match(btc, /^Bitcoin payments are paused/);
  assert.match(btc, /\$5\.12/);
  assert.match(btc, /\$5\.00/);
  assert.match(feeBalanceDueMessage({ network: "base", balanceUsd: 6 }), /^Direct transfers are paused/);
  assert.match(feeBalanceDueMessage({ network: "solana", balanceUsd: 6 }), /^Solana payments are paused/);
});

// ---------------------------------------------------------------------------
// The limit: platform-wide default and an account's own
// ---------------------------------------------------------------------------

test("limit: the range an operator can set, and the default", () => {
  assert.equal(FEE_BALANCE_LIMIT_USD, 5);
  assert.equal(FEE_BALANCE_LIMIT_MIN_USD, 1);
  assert.equal(FEE_BALANCE_LIMIT_MAX_USD, 100000);
  assert.equal(FEE_BALANCE_LIMIT_SETTING_KEY, "fee_balance_limit_usd");
  assert.ok(
    FEE_BALANCE_MIN_PAYMENT_USD <= FEE_BALANCE_LIMIT_MIN_USD,
    "a balance at the lowest limit can still be paid"
  );
});

test("limit: numbers and decimal text are rounded to the cent and clamped", () => {
  assert.equal(clampFeeBalanceLimit(25), 25);
  assert.equal(clampFeeBalanceLimit("25.50"), 25.5);
  assert.equal(clampFeeBalanceLimit("25.00"), 25, "a NUMERIC(18,2) column read as text");
  assert.equal(clampFeeBalanceLimit(" 40 "), 40);
  assert.equal(clampFeeBalanceLimit(".5e1"), 5);
  assert.equal(clampFeeBalanceLimit("1e3"), 1000);
  assert.equal(clampFeeBalanceLimit(7.499), 7.5);
  assert.equal(clampFeeBalanceLimit("10.004"), 10);
  // Clamped to 1..100000.
  assert.equal(clampFeeBalanceLimit(1), 1);
  assert.equal(clampFeeBalanceLimit(0.999), 1);
  assert.equal(clampFeeBalanceLimit(0), 1);
  assert.equal(clampFeeBalanceLimit("-20"), 1);
  assert.equal(clampFeeBalanceLimit(100000), 100000);
  assert.equal(clampFeeBalanceLimit(100000.01), 100000);
  assert.equal(clampFeeBalanceLimit("1e9"), 100000);
  // Not a finite number: null, so the next source decides.
  for (const bad of [null, undefined, "", "   ", "ten", "5 USD", "5,50", "0x10", "Infinity", "NaN", "1e400", Number.NaN, Infinity, -Infinity, true, {}, [5]]) {
    assert.equal(clampFeeBalanceLimit(bad), null, `${typeof bad} ${String(bad)}`);
  }
});

test("limit: an account's own limit overrides the platform-wide one", () => {
  assert.deepEqual(resolveFeeBalanceLimit(null, 5), { limitUsd: 5, source: "default" });
  assert.deepEqual(resolveFeeBalanceLimit(undefined, 12.5), { limitUsd: 12.5, source: "default" });
  assert.deepEqual(resolveFeeBalanceLimit("25.00", 5), { limitUsd: 25, source: "custom" });
  assert.deepEqual(resolveFeeBalanceLimit(2, 10), { limitUsd: 2, source: "custom" }, "lower than the platform's is allowed");
  assert.deepEqual(
    resolveFeeBalanceLimit(5, 5),
    { limitUsd: 5, source: "custom" },
    "still the account's own when it equals the platform's: it stays if the platform's changes"
  );
  assert.deepEqual(resolveFeeBalanceLimit("500000", 5), { limitUsd: 100000, source: "custom" });
  assert.deepEqual(resolveFeeBalanceLimit(0, 5), { limitUsd: 1, source: "custom" });
  // An empty or broken value is no limit of its own.
  assert.deepEqual(resolveFeeBalanceLimit("", 7), { limitUsd: 7, source: "default" });
  assert.deepEqual(resolveFeeBalanceLimit("garbage", 7), { limitUsd: 7, source: "default" });
  // An unusable platform value falls back to the $5 default.
  assert.deepEqual(resolveFeeBalanceLimit(null, Number.NaN), { limitUsd: 5, source: "default" });
  assert.deepEqual(resolveFeeBalanceLimit(null, 0), { limitUsd: 1, source: "default" });
  assert.deepEqual(resolveFeeBalanceLimit(null, 1e9), { limitUsd: 100000, source: "default" });
});

test("limit: the balance is compared with the account's limit, above and below", () => {
  // A custom limit above the balance: nothing is paused.
  assert.deepEqual(describeFeeBalance(7.2, 25), { balanceUsd: 7.2, limitUsd: 25, blocked: false, payable: true });
  // A custom limit below the balance: paused at once.
  assert.deepEqual(describeFeeBalance(3, 2), { balanceUsd: 3, limitUsd: 2, blocked: true, payable: true });
  // Exactly at the limit, after rounding to the cent, as with the default.
  assert.equal(describeFeeBalance(24.996, 25).blocked, true);
  assert.equal(describeFeeBalance(24.994, 25).blocked, false);
  assert.equal(describeFeeBalance(25, 25).blocked, true);
  // Without a limit: the default.
  assert.equal(describeFeeBalance(5).limitUsd, FEE_BALANCE_LIMIT_USD);
  assert.deepEqual(describeFeeBalance(4.99), describeFeeBalance(4.99, FEE_BALANCE_LIMIT_USD));
  // Out-of-range limits are clamped as the gate clamps them.
  assert.deepEqual(describeFeeBalance(1, 0.2), { balanceUsd: 1, limitUsd: 1, blocked: true, payable: true });
  assert.equal(describeFeeBalance(200000, 1e9).limitUsd, 100000);
  assert.equal(describeFeeBalance(4, Number.NaN).limitUsd, 5);
  // Whatever the limit, a balance that pauses rails can be paid.
  for (const limit of [1, 1.01, 5, 99.99, 100000]) {
    const state = describeFeeBalance(limit, limit);
    assert.equal(state.blocked, true, `at ${limit}`);
    assert.equal(state.payable, true, `payable at ${limit}`);
  }
});

test("limit: the paused-rail message names the account's own limit", () => {
  const custom = feeBalanceDueMessage({ network: "tron", balanceUsd: 30.5, limitUsd: 25 });
  assert.equal(
    custom,
    "TRON payments are paused for this store: its Payvify fee balance has reached $30.50 (limit $25.00). The store owner can pay the balance from the dashboard to turn them back on."
  );
  assert.match(
    feeBalanceDueMessage({ network: "bitcoin", balanceUsd: 1500, limitUsd: 1250 }),
    /has reached \$1,500\.00 \(limit \$1,250\.00\)/
  );
  assert.match(feeBalanceDueMessage({ network: "base", balanceUsd: 6 }), /\(limit \$5\.00\)/, "the default when none is given");
  assert.match(feeBalanceDueMessage({ network: "base", balanceUsd: 6, limitUsd: 0 }), /\(limit \$1\.00\)/, "clamped");
  assert.equal(formatFeeBalanceUsd(100000), "$100,000.00");
  assert.equal(formatFeeBalanceUsd(Number.NaN), "$0.00");
});

test("limit: a payer is told what to do, never the store's balance or the limit set for it", () => {
  assert.equal(
    feeBalanceDuePayerMessage({ canChooseAnotherCoin: true }),
    "This store cannot take payments in this coin right now. Choose another coin."
  );
  assert.equal(
    feeBalanceDuePayerMessage({ canChooseAnotherCoin: false }),
    "This store cannot take payments in this coin right now. Ask the store for another way to pay."
  );
  for (const canChooseAnotherCoin of [true, false]) {
    assert.doesNotMatch(feeBalanceDuePayerMessage({ canChooseAnotherCoin }), /\$|\d|limit|balance|fee/i);
  }
});

const PLATFORM_ROW = {
  id: 1,
  fee_percent: 0.5,
  promo_zero_fee: 0,
  treasury_base: "",
  treasury_polygon: "",
  treasury_arbitrum: "",
  treasury_bsc: "",
  treasury_base_sepolia: "",
  router_base: "",
  router_polygon: "",
  router_arbitrum: "",
  router_bsc: "",
  router_base_sepolia: "",
  updated_at: "2026-11-30T00:00:00.000Z",
};

test("limit: the platform-wide setting, $5 while unset or invalid", async () => {
  const { buildResolvedConfig } = await import("../src/lib/runtime-config");
  const limitFor = (settings: Record<string, string>) => buildResolvedConfig(PLATFORM_ROW, settings).feeBalanceLimitUsd;
  assert.equal(limitFor({}), 5, "missing");
  assert.equal(limitFor({ fee_balance_limit_usd: "" }), 5, "empty");
  assert.equal(limitFor({ fee_balance_limit_usd: "ten" }), 5, "not a number");
  assert.equal(limitFor({ fee_balance_limit_usd: "12.5" }), 12.5);
  assert.equal(limitFor({ fee_balance_limit_usd: "250" }), 250);
  assert.equal(limitFor({ fee_balance_limit_usd: "0" }), 1, "clamped up");
  assert.equal(limitFor({ fee_balance_limit_usd: "999999" }), 100000, "clamped down");
});

// ---------------------------------------------------------------------------
// The store: per-account limits against an in-memory database (no real DB)
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;

/** Answers the fee ledger's statements from memory and refuses anything else. */
class FakeLedgerDb {
  /** Raw ledger sums per user id. */
  balances = new Map<string, number>();
  /** users.fee_balance_limit_usd as PostgreSQL returns ::text; null = not set. Users absent here do not exist. */
  limits = new Map<string, string | null>();
  /** Before the schema_fee_limit_override_v1 migration. */
  missingColumn = false;
  /** Any other failure of the limit read. */
  limitReadError: Error | null = null;
  statements: string[] = [];

  async query(sqlRaw: string, params: unknown[] = []) {
    const sql = sqlRaw.replace(/\s+/g, " ").trim();
    this.statements.push(sql);
    const result = (rows: Row[]) => ({ rows, rowCount: rows.length });
    if (sql === "SELECT COALESCE(SUM(amount_usd), 0)::text AS balance FROM fee_ledger WHERE user_id = $1") {
      return result([{ balance: String(this.balances.get(String(params[0])) ?? 0) }]);
    }
    if (sql === "SELECT fee_balance_limit_usd::text AS limit_usd FROM users WHERE id = $1") {
      if (this.missingColumn) {
        throw Object.assign(new Error('column "fee_balance_limit_usd" does not exist'), { code: "42703", severity: "ERROR" });
      }
      if (this.limitReadError) throw this.limitReadError;
      const id = String(params[0]);
      return result(this.limits.has(id) ? [{ limit_usd: this.limits.get(id) ?? null }] : []);
    }
    if (sql.startsWith("SELECT l.user_id, u.username,")) {
      const readsOwnLimits = sql.includes("u.fee_balance_limit_usd::text AS limit_override");
      if (readsOwnLimits) {
        assert.match(sql, /GROUP BY l\.user_id, u\.username, u\.fee_balance_limit_usd ORDER BY/);
        if (this.missingColumn) {
          throw Object.assign(new Error('column u.fee_balance_limit_usd does not exist'), { code: "42703", severity: "ERROR" });
        }
      } else {
        // The read without the column: every account follows the platform-wide limit.
        assert.match(sql, /NULL::text AS limit_override/);
        assert.match(sql, /GROUP BY l\.user_id, u\.username ORDER BY/);
        assert.doesNotMatch(sql, /fee_balance_limit_usd/);
      }
      return result(
        [...this.balances.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([userId, sum]) => ({
            user_id: userId,
            username: this.limits.has(userId) ? userId : null,
            store_names: null,
            balance_usd: String(sum),
            accrued_usd: String(Math.max(0, sum)),
            paid_usd: "0",
            last_entry_at: null,
            limit_override: readsOwnLimits ? this.limits.get(userId) ?? null : null,
          }))
      );
    }
    throw new Error(`Unexpected statement in this test: ${sql}`);
  }
}

async function withFakeLedger<T>(
  settings: Record<string, string>,
  work: (db: FakeLedgerDb, store: typeof import("../src/lib/fee-ledger-store")) => Promise<T>
): Promise<T> {
  const { buildResolvedConfig } = await import("../src/lib/runtime-config");
  const store = await import("../src/lib/fee-ledger-store");
  const db = new FakeLedgerDb();
  const globals = globalThis as Record<string, unknown>;
  const saved = {
    pool: globals.__payvifyPgPool,
    ready: globals.__payvifyDbReady,
    runtime: globals.__payvifyRuntimeConfigCache,
  };
  globals.__payvifyPgPool = {
    query: (sql: string, params?: unknown[]) => db.query(sql, params),
    connect: async () => {
      throw new Error("No transactions in this test.");
    },
  };
  globals.__payvifyDbReady = true;
  globals.__payvifyRuntimeConfigCache = {
    expiresAt: Date.now() + 60_000,
    data: buildResolvedConfig(PLATFORM_ROW, settings),
  };
  try {
    return await work(db, store);
  } finally {
    globals.__payvifyPgPool = saved.pool;
    globals.__payvifyDbReady = saved.ready;
    globals.__payvifyRuntimeConfigCache = saved.runtime;
  }
}

const TRON_STORE = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const tronRail = (userId: string) => ({
  userId,
  network: "tron",
  family: "tron" as const,
  resolvedMode: "direct_p2p" as const,
  platformFeePercent: 0.5,
  merchantWallet: TRON_STORE,
  treasuryWallet: "",
});
const isFeeDue = (limitText: string) => (err: unknown) =>
  err instanceof Error &&
  (err as { code?: string }).code === "FEE_BALANCE_DUE" &&
  err.message.includes(`(limit ${limitText})`);

test("store: an account's own limit, read on every call", async () => {
  await withFakeLedger({}, async (db, store) => {
    db.limits.set("usr_custom", "25.00");
    db.limits.set("usr_plain", null);
    assert.deepEqual(await store.getFeeBalanceLimitForUser("usr_custom"), { limitUsd: 25, source: "custom" });
    assert.deepEqual(await store.getFeeBalanceLimitForUser("usr_plain"), { limitUsd: 5, source: "default" });
    assert.deepEqual(await store.getFeeBalanceLimitForUser("usr_gone"), { limitUsd: 5, source: "default" }, "no such user");
    // The operator changes it: the next read sees it, nothing is cached.
    db.limits.set("usr_custom", "40.00");
    assert.deepEqual(await store.getFeeBalanceLimitForUser("usr_custom"), { limitUsd: 40, source: "custom" });
  });
  await withFakeLedger({ fee_balance_limit_usd: "12.5" }, async (db, store) => {
    db.limits.set("usr_plain", null);
    assert.deepEqual(await store.getFeeBalanceLimitForUser("usr_plain"), { limitUsd: 12.5, source: "default" });
  });
});

test("store: the balance state carries the account's limit and where it comes from", async () => {
  await withFakeLedger({}, async (db, store) => {
    db.balances.set("usr_a", 7.5);
    db.limits.set("usr_a", "25.00");
    assert.deepEqual(await store.getFeeBalanceForUser("usr_a"), {
      balanceUsd: 7.5,
      limitUsd: 25,
      blocked: false,
      payable: true,
      limitSource: "custom",
    });
    db.limits.set("usr_a", "5.00");
    assert.deepEqual(await store.getFeeBalanceForUser("usr_a"), {
      balanceUsd: 7.5,
      limitUsd: 5,
      blocked: true,
      payable: true,
      limitSource: "custom",
    });
    db.limits.set("usr_a", null);
    db.balances.set("usr_a", 4.994);
    assert.deepEqual(await store.getFeeBalanceForUser("usr_a"), {
      balanceUsd: 4.99,
      limitUsd: 5,
      blocked: false,
      payable: true,
      limitSource: "default",
    });
  });
});

test("store: the gate refuses at the account's own limit and allows below it", async () => {
  await withFakeLedger({}, async (db, store) => {
    db.limits.set("usr_a", "25.00");
    // $7.50 owed: over the $5 default, under this account's $25.
    db.balances.set("usr_a", 7.5);
    await store.assertFeeBalanceAllowsRail(tronRail("usr_a"));
    db.balances.set("usr_a", 24.99);
    await store.assertFeeBalanceAllowsRail(tronRail("usr_a"));
    // At its limit: refused, and the refusal names that limit.
    db.balances.set("usr_a", 25);
    await assert.rejects(store.assertFeeBalanceAllowsRail(tronRail("usr_a")), isFeeDue("$25.00"));
    // Raised: open again at once.
    db.limits.set("usr_a", "50.00");
    await store.assertFeeBalanceAllowsRail(tronRail("usr_a"));
    // Lowered below the balance: paused at once.
    db.limits.set("usr_a", "10.00");
    await assert.rejects(store.assertFeeBalanceAllowsRail(tronRail("usr_a")), isFeeDue("$10.00"));
    // Back to the platform default.
    db.limits.set("usr_a", null);
    db.balances.set("usr_a", 4.5);
    await store.assertFeeBalanceAllowsRail(tronRail("usr_a"));
    db.balances.set("usr_a", 5);
    await assert.rejects(store.assertFeeBalanceAllowsRail(tronRail("usr_a")), isFeeDue("$5.00"));

    // A rail that takes the fee on-chain is never refused, and nothing is read for it.
    const before = db.statements.length;
    await store.assertFeeBalanceAllowsRail({
      ...tronRail("usr_a"),
      network: "base",
      family: "evm",
      resolvedMode: "router_split",
      merchantWallet: "0x9a96684E88aa5acE97bf304F72D5ea89b269D2B7",
    });
    assert.equal(db.statements.length, before);
  });
});

test("store: the platform-wide limit applies to accounts without their own", async () => {
  await withFakeLedger({ fee_balance_limit_usd: "10" }, async (db, store) => {
    db.limits.set("usr_b", null);
    db.balances.set("usr_b", 9.99);
    await store.assertFeeBalanceAllowsRail(tronRail("usr_b"));
    db.balances.set("usr_b", 10);
    await assert.rejects(store.assertFeeBalanceAllowsRail(tronRail("usr_b")), isFeeDue("$10.00"));
    // An account with its own lower limit is paused below the platform's.
    db.limits.set("usr_c", "2.00");
    db.balances.set("usr_c", 3);
    await assert.rejects(store.assertFeeBalanceAllowsRail(tronRail("usr_c")), isFeeDue("$2.00"));
  });
});

test("store: before the migration every account uses the platform-wide limit; other failures surface", async () => {
  await withFakeLedger({ fee_balance_limit_usd: "8" }, async (db, store) => {
    const originalWarn = console.warn;
    const warnings: string[] = [];
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map(String).join(" "));
    };
    try {
      db.missingColumn = true;
      db.balances.set("usr_a", 7);
      assert.deepEqual(await store.getFeeBalanceLimitForUser("usr_a"), { limitUsd: 8, source: "default" });
      await store.assertFeeBalanceAllowsRail(tronRail("usr_a"));
      db.balances.set("usr_a", 8);
      await assert.rejects(store.assertFeeBalanceAllowsRail(tronRail("usr_a")), isFeeDue("$8.00"));
      assert.equal(warnings.length, 1, "said once, not on every invoice");
      assert.match(warnings[0], /fee_balance_limit_usd does not exist yet/);

      db.missingColumn = false;
      db.limitReadError = Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014", severity: "ERROR" });
      await assert.rejects(store.getFeeBalanceForUser("usr_a"), /statement timeout/, "a real failure is not hidden");
    } finally {
      console.warn = originalWarn;
    }
  });
});

test("store: the operator's list gives each account its limit, its source and whether it is paused", async () => {
  await withFakeLedger({ fee_balance_limit_usd: "10" }, async (db, store) => {
    db.balances.set("usr_custom_low", 7.5);
    db.limits.set("usr_custom_low", "5.00");
    db.balances.set("usr_platform", 9.5);
    db.limits.set("usr_platform", null);
    db.balances.set("usr_custom_high", 30);
    db.limits.set("usr_custom_high", "100.00");
    db.balances.set("usr_rounded", 9.996);
    db.limits.set("usr_rounded", null);
    db.balances.set("usr_deleted", 12);
    const byId = new Map((await store.listAccountFeeBalances()).map((a) => [a.user_id, a]));
    const pick = (id: string) => {
      const a = byId.get(id)!;
      return { limit_usd: a.limit_usd, limit_source: a.limit_source, blocked: a.blocked };
    };
    assert.deepEqual(pick("usr_custom_low"), { limit_usd: 5, limit_source: "custom", blocked: true });
    assert.deepEqual(pick("usr_platform"), { limit_usd: 10, limit_source: "default", blocked: false });
    assert.deepEqual(pick("usr_custom_high"), { limit_usd: 100, limit_source: "custom", blocked: false });
    assert.deepEqual(pick("usr_rounded"), { limit_usd: 10, limit_source: "default", blocked: true }, "rounded to $10.00 as the gate does");
    assert.deepEqual(pick("usr_deleted"), { limit_usd: 10, limit_source: "default", blocked: true });
    assert.equal(byId.get("usr_deleted")!.username, "(deleted account)");
    assert.equal(byId.get("usr_custom_high")!.balance_usd, 30);
  });
});

test("store: before the migration the operator's list still loads, every account against the platform-wide limit", async () => {
  await withFakeLedger({ fee_balance_limit_usd: "10" }, async (db, store) => {
    const originalWarn = console.warn;
    console.warn = () => {};
    try {
      db.missingColumn = true;
      db.balances.set("usr_a", 12);
      db.limits.set("usr_a", "50.00"); // not readable yet: the column does not exist
      db.balances.set("usr_b", 9.994);
      db.limits.set("usr_b", null);
      const list = await store.listAccountFeeBalances();
      assert.deepEqual(
        list.map((a) => [a.user_id, a.limit_usd, a.limit_source, a.blocked]),
        [
          ["usr_a", 10, "default", true],
          ["usr_b", 10, "default", false],
        ]
      );
      // The same answer the gate gives for that account without the column.
      assert.deepEqual(await store.getFeeBalanceLimitForUser("usr_a"), { limitUsd: 10, source: "default" });
      // Any other failure still surfaces.
      db.missingColumn = false;
      const failing = db.query.bind(db);
      db.query = async (sqlRaw: string, params: unknown[] = []) => {
        if (/^\s*SELECT l\.user_id/.test(sqlRaw)) {
          throw Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014", severity: "ERROR" });
        }
        return failing(sqlRaw, params);
      };
      await assert.rejects(store.listAccountFeeBalances(), /statement timeout/);
    } finally {
      console.warn = originalWarn;
    }
  });
});

// Real, well-known Solana addresses, used only as public keys.
const PAYER = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const MERCHANT = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const TREASURY = "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const BLOCKHASH = "GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi";

test("a Solana USDC payment with a fee carries both transfers and the reference", async () => {
  assert.equal(solanaPaymentHasSplit({ merchantWallet: MERCHANT, treasuryWallet: TREASURY, feeUnits: 50_000n }), true);
  const tx = await buildSolanaPaymentTransaction({
    payer: PAYER,
    merchantWallet: MERCHANT,
    treasuryWallet: TREASURY,
    currency: "USDC",
    tokenMint: USDC_MINT,
    tokenDecimals: 6,
    totalUnits: 10_000_000n,
    merchantUnits: 9_950_000n,
    feeUnits: 50_000n,
    reference: TREASURY,
    memo: "payvify:inv_test",
    recentBlockhash: BLOCKHASH,
    lastValidBlockHeight: 1,
  });
  // memo, create merchant ATA, transfer to merchant, create treasury ATA, transfer to treasury
  assert.equal(tx.instructions.length, 5);
  const transfers = tx.instructions.filter((ix) => ix.data.length === 10 && ix.data[0] === 12);
  assert.equal(transfers.length, 2);
  const amount = (data: Uint8Array) => {
    let value = 0n;
    for (let i = 8; i >= 1; i--) value = (value << 8n) | BigInt(data[i]);
    return value;
  };
  assert.equal(amount(transfers[0].data), 9_950_000n);
  assert.equal(amount(transfers[1].data), 50_000n);
  assert.equal(transfers[0].data[9], 6);
  // The reference key rides on the merchant transfer only.
  assert.equal(transfers[0].keys.length, 5);
  assert.equal(transfers[1].keys.length, 4);
  assert.equal(new TextDecoder().decode(tx.instructions[0].data), "payvify:inv_test");
});

test("without a treasury the whole amount goes to the merchant in one transfer", async () => {
  assert.equal(solanaPaymentHasSplit({ merchantWallet: MERCHANT, treasuryWallet: "", feeUnits: 0n }), false);
  assert.equal(solanaPaymentHasSplit({ merchantWallet: MERCHANT, treasuryWallet: MERCHANT, feeUnits: 5n }), false);
  const tx = await buildSolanaPaymentTransaction({
    payer: PAYER,
    merchantWallet: MERCHANT,
    treasuryWallet: "",
    currency: "SOL",
    tokenMint: "",
    tokenDecimals: 9,
    totalUnits: 1_000_000_000n,
    merchantUnits: 1_000_000_000n,
    feeUnits: 0n,
    reference: null,
    memo: null,
    recentBlockhash: BLOCKHASH,
    lastValidBlockHeight: 1,
  });
  assert.equal(tx.instructions.length, 1);
});

test("a split that does not add up is refused", async () => {
  await assert.rejects(
    buildSolanaPaymentTransaction({
      payer: PAYER,
      merchantWallet: MERCHANT,
      treasuryWallet: TREASURY,
      currency: "SOL",
      tokenMint: "",
      tokenDecimals: 9,
      totalUnits: 1_000n,
      merchantUnits: 900n,
      feeUnits: 50n,
      reference: null,
      memo: null,
      recentBlockhash: BLOCKHASH,
      lastValidBlockHeight: 1,
    }),
    /do not add up/
  );
});
