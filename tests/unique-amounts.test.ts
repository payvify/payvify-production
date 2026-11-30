import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseUnits, formatUnits } from "viem";
import {
  PRICE_QUOTED_MAX_OFFSET_STEPS,
  STABLECOIN_MAX_OFFSET_STEPS,
  STABLECOIN_START_WINDOW,
  UNIQUE_AMOUNT_INDEX,
  UNIQUE_AMOUNT_MAX_ATTEMPTS,
  formatUnitsFixed,
  isUniqueAmountViolation,
  needsUniqueAmount,
  offsetSearchOrder,
  paymentMatchAmounts,
  pickUniqueOffset,
  stablecoinOffsetPlan,
} from "../src/lib/unique-amounts";
import {
  CoinAmountTooSmallError,
  classifyCachedPrice,
  coinMinimumMessage,
  coinMinimumUsd,
  convertUsdToNativeAssetUnits,
  formatCoinMinimum,
  isBelowCoinMinimum,
  peekSpotPrice,
  quoteStepUnits,
  quoteUnits,
  rawQuoteUnits,
} from "../src/lib/price-feed";
import { tronAddressFromHex } from "../src/lib/address-validation";

// ---------------------------------------------------------------------------
// The offset search
// ---------------------------------------------------------------------------

test("steps are tried from the start, then wrap around to 1", () => {
  assert.deepEqual(offsetSearchOrder({ maxSteps: 4 }), [1, 2, 3, 4]);
  assert.deepEqual(offsetSearchOrder({ maxSteps: 7, startStep: 5 }), [5, 6, 7, 1, 2, 3, 4]);
  assert.deepEqual(offsetSearchOrder({ maxSteps: 3, startStep: 99 }), [3, 1, 2], "a start past the end is clamped");
  assert.deepEqual(offsetSearchOrder({ maxSteps: 3, startStep: 0 }), [1, 2, 3]);
});

test("the smallest free offset, one step at a time (Bitcoin: one satoshi)", () => {
  const plan = { baseUnits: 41800n, stepUnits: 1n, maxSteps: PRICE_QUOTED_MAX_OFFSET_STEPS };
  assert.deepEqual(pickUniqueOffset(plan, new Set()), { step: 1, units: 41801n }, "never the bare quote");
  assert.deepEqual(pickUniqueOffset(plan, new Set(["41801", "41802"])), { step: 3, units: 41803n });
  // An amount of a recently expired invoice is avoided while another is free...
  assert.deepEqual(pickUniqueOffset(plan, new Set(["41801"]), new Set(["41802", "41803"])), {
    step: 4,
    units: 41804n,
  });
  // ...and used only when every other amount is taken.
  const tiny = { baseUnits: 100n, stepUnits: 1n, maxSteps: 3 };
  assert.deepEqual(pickUniqueOffset(tiny, new Set(["101", "103"]), new Set(["102"])), { step: 2, units: 102n });
  assert.equal(pickUniqueOffset(tiny, new Set(["101", "102", "103"])), null, "every amount taken");
});

test("many invoices for the same quote all get different amounts", () => {
  const plan = { baseUnits: 1_000_000n, stepUnits: 1n, maxSteps: PRICE_QUOTED_MAX_OFFSET_STEPS };
  const taken = new Set<string>();
  for (let i = 1; i <= 50; i++) {
    const choice = pickUniqueOffset(plan, taken);
    assert.ok(choice);
    assert.equal(choice.step, i, "the smallest free step each time");
    assert.equal(taken.has(choice.units.toString()), false);
    taken.add(choice.units.toString());
  }
  assert.equal(taken.size, 50);
  // At most 999 steps for a market-priced coin.
  const full = new Set<string>();
  for (let s = 1; s <= PRICE_QUOTED_MAX_OFFSET_STEPS; s++) full.add((1_000_000n + BigInt(s)).toString());
  assert.equal(pickUniqueOffset(plan, full), null);
});

test("an 18-decimal coin moves by its shown precision, so the amount shown is the amount expected", () => {
  const step = quoteStepUnits("ETH");
  assert.equal(step, 10n ** 10n, "8 shown decimals of an 18-decimal coin");
  const { payAmountUnits } = quoteUnits(25, 3000, "ETH");
  const choice = pickUniqueOffset({ baseUnits: payAmountUnits, stepUnits: step, maxSteps: 999 }, new Set());
  assert.ok(choice);
  const shown = formatUnits(choice.units, 18);
  assert.equal(shown, "0.00833334");
  assert.equal(parseUnits(shown, 18), choice.units, "shown amount converts back to the exact units");
  for (const coin of ["BTC", "LTC", "DOGE", "TRX"] as const) {
    assert.equal(quoteStepUnits(coin), 1n, `${coin} moves by its smallest unit`);
  }
});

// ---------------------------------------------------------------------------
// Direct stablecoins (four decimals, as before)
// ---------------------------------------------------------------------------

test("a direct stablecoin keeps its four-decimal offset", () => {
  const plan = stablecoinOffsetPlan({ pegAmount: 25, decimals: 6, startStep: 31 });
  assert.equal(plan.baseUnits, 25_000_000n);
  assert.equal(plan.stepUnits, 100n, "0.0001 of a 6-decimal coin");
  assert.equal(plan.maxSteps, STABLECOIN_MAX_OFFSET_STEPS);
  const choice = pickUniqueOffset(plan, new Set(["25003100"]));
  assert.deepEqual(choice, { step: 32, units: 25_003_200n });
  assert.equal(formatUnitsFixed(choice!.units, 6, 4), "25.0032");
  // BNB Smart Chain stablecoins have 18 decimals: same amount, same text.
  const bsc = stablecoinOffsetPlan({ pegAmount: 25, decimals: 18, startStep: 31 });
  const bscChoice = pickUniqueOffset(bsc, new Set());
  assert.equal(formatUnitsFixed(bscChoice!.units, 18, 4), "25.0031");
  assert.equal(parseUnits("25.0031", 18), bscChoice!.units);
  // Cents are kept exactly, euro amounts too.
  assert.equal(stablecoinOffsetPlan({ pegAmount: 19.99, decimals: 6, startStep: 11 }).baseUnits, 19_990_000n);
  assert.equal(STABLECOIN_START_WINDOW.min, 11);
  assert.equal(STABLECOIN_START_WINDOW.max, 95);
});

test("an offset wraps around to the first steps when the window is busy", () => {
  const plan = { baseUnits: 0n, stepUnits: 1n, maxSteps: 5, startStep: 4 };
  assert.deepEqual(pickUniqueOffset(plan, new Set(["4", "5"])), { step: 1, units: 1n });
});

test("amounts are formatted with exactly the shown decimals, never rounded", () => {
  assert.equal(formatUnitsFixed(25_003_100n, 6, 4), "25.0031");
  assert.equal(formatUnitsFixed(1_000_000n, 6, 4), "1.0000");
  assert.equal(formatUnitsFixed(5n, 0, 0), "5");
  assert.throws(() => formatUnitsFixed(25_003_101n, 6, 4), /more precision/);
  assert.throws(() => formatUnitsFixed(1n, 2, 4), /More digits/);
  assert.throws(() => stablecoinOffsetPlan({ pegAmount: 1, decimals: 2, startStep: 1 }), /4 decimals/);
});

// ---------------------------------------------------------------------------
// Which invoices need it, and how a lost race is recognised
// ---------------------------------------------------------------------------

test("which payments are matched by their amount", () => {
  assert.equal(needsUniqueAmount({ network: "bitcoin", settlementMode: "direct_p2p" }), true);
  assert.equal(needsUniqueAmount({ network: "tron", settlementMode: "direct_p2p" }), true);
  assert.equal(needsUniqueAmount({ network: "base", settlementMode: "direct_p2p" }), true);
  assert.equal(needsUniqueAmount({ network: "base", settlementMode: "router_split" }), false, "router event names the invoice");
  assert.equal(needsUniqueAmount({ network: "solana", settlementMode: "direct_p2p" }), false, "reference key names the invoice");
  assert.equal(needsUniqueAmount({ network: "solana", settlementMode: "router_split", kind: "payment" }), false);
  // The address scan matches a split-output Bitcoin payment by its exact amount too.
  assert.equal(needsUniqueAmount({ network: "bitcoin", settlementMode: "router_split" }), true);
  // A fee payment into the platform's Solana address, which every merchant's fee
  // payment uses, can arrive as a plain transfer without the reference key.
  assert.equal(needsUniqueAmount({ network: "solana", settlementMode: "direct_p2p", kind: "fee_settlement" }), true);
  assert.equal(needsUniqueAmount({ network: "tron", settlementMode: "direct_p2p", kind: "fee_settlement" }), true);
});

test("a split-output Bitcoin payment is recognised by its whole amount and by the store's share", () => {
  // 0.5% of 200,001 sats is 1,000 (rounded down): the share is 199,001.
  assert.deepEqual(
    paymentMatchAmounts({ network: "bitcoin", settlementMode: "router_split", feePercent: 0.5, units: 200_001n }),
    [200_001n, 199_001n]
  );
  assert.deepEqual(paymentMatchAmounts({ network: "bitcoin", settlementMode: "direct_p2p", feePercent: 0, units: 200_001n }), [200_001n]);
  assert.deepEqual(paymentMatchAmounts({ network: "bitcoin", settlementMode: "router_split", feePercent: 0, units: 5n }), [5n], "no fee, one amount");
  assert.deepEqual(paymentMatchAmounts({ network: "base", settlementMode: "router_split", feePercent: 0.5, units: 25_000_000n }), [25_000_000n]);
  assert.deepEqual(paymentMatchAmounts({ network: "tron", settlementMode: "direct_p2p", feePercent: 0, units: 25_003_100n }), [25_003_100n]);
});

test("two split invoices one satoshi apart across a fee step never share the store's share", () => {
  // At 0.5% the fee grows by one satoshi every 200: 200,199 and 200,200 both
  // leave a share of 199,199, so a two-output payment for one would also pay
  // the other. The second invoice skips that amount.
  const split = (units: bigint) => paymentMatchAmounts({ network: "bitcoin", settlementMode: "router_split", feePercent: 0.5, units });
  assert.equal(split(200_199n)[1], split(200_200n)[1]);
  const plan = { baseUnits: 200_000n, stepUnits: 1n, maxSteps: PRICE_QUOTED_MAX_OFFSET_STEPS, startStep: 199, matchAmounts: split };
  const first = pickUniqueOffset(plan, new Set());
  assert.deepEqual(first, { step: 199, units: 200_199n });
  const taken = new Set(split(first!.units).map(String));
  const second = pickUniqueOffset(plan, taken);
  assert.deepEqual(second, { step: 201, units: 200_201n }, "200,200 would repeat the share 199,199");
  assert.notEqual(split(second!.units)[1], split(first!.units)[1]);
  // Without the shares, only the whole amounts would have been compared.
  assert.deepEqual(pickUniqueOffset({ ...plan, matchAmounts: undefined }, new Set(["200199"])), { step: 200, units: 200_200n });
  // A share may not equal another open invoice's whole amount either.
  assert.deepEqual(pickUniqueOffset({ ...plan, startStep: 1 }, new Set(["199001"])), { step: 2, units: 200_002n });
});

test("a unique violation on the open-amount index is retried, nothing else is", () => {
  assert.equal(isUniqueAmountViolation({ code: "23505", constraint: UNIQUE_AMOUNT_INDEX }), true);
  assert.equal(
    isUniqueAmountViolation({ code: "23505", message: `duplicate key value violates unique constraint "${UNIQUE_AMOUNT_INDEX}"` }),
    true
  );
  assert.equal(isUniqueAmountViolation({ code: "23505", constraint: "idx_invoices_paid_tx_unique" }), false);
  assert.equal(isUniqueAmountViolation({ code: "23503", constraint: UNIQUE_AMOUNT_INDEX }), false);
  assert.equal(isUniqueAmountViolation(new Error("boom")), false);
  assert.equal(isUniqueAmountViolation(null), false);
  assert.equal(UNIQUE_AMOUNT_MAX_ATTEMPTS, 20);
});

test("the database index matches the rule and is added under one new marker", () => {
  const root = typeof __dirname === "string" ? path.resolve(__dirname, "..") : process.cwd();
  const db = readFileSync(path.join(root, "src", "lib", "db.ts"), "utf8");
  const ddl = /const SCHEMA_ROUND3_DDL = `([\s\S]*?)`;/.exec(db)?.[1] ?? "";
  assert.match(ddl, new RegExp(`CREATE UNIQUE INDEX IF NOT EXISTS ${UNIQUE_AMOUNT_INDEX}`));
  assert.match(ddl, /ON invoices \(network, LOWER\(merchant_wallet\), currency, pay_amount_units\)/);
  // Every amount the application made unique: direct transfers, Bitcoin in
  // both modes and Solana fee payments. The predicate names no mode or network.
  const indexDdl = new RegExp(`CREATE UNIQUE INDEX IF NOT EXISTS ${UNIQUE_AMOUNT_INDEX}[\\s\\S]*?;`).exec(ddl)?.[0] ?? "";
  assert.match(indexDdl, /WHERE status IN \('pending', 'confirming'\)\s+AND micro_offset > 0;$/);
  assert.doesNotMatch(indexDdl, /settlement_mode|network <>|kind/, "split-output Bitcoin and Solana fee payments are covered");
  assert.match(ddl, /idx_invoices_merchant_order ON invoices \(merchant_id, order_id\)/);
  assert.match(ddl, /idx_security_logs_user_created ON security_logs \(user_id, created_at DESC\)/);
  assert.match(ddl, /idx_admin_audit_target ON admin_audit_logs \(target\)/);
  assert.match(ddl, /ALTER TABLE invoices ADD COLUMN IF NOT EXISTS last_scanned_at TEXT/);
  // The only data change: the seeded header banner text, and only while the
  // banner still holds the seeded wording (an edited banner is left alone).
  const bannerUpdate = /UPDATE ad_slots[\s\S]*?WHERE slot_key = 'header_banner'\s+AND position\('Accept USDC & USDT Globally at 0\.50% Flat Fee' in html_code\) > 0;/;
  assert.match(ddl, bannerUpdate, "the banner update is guarded by the seeded wording");
  assert.doesNotMatch(ddl.replace(bannerUpdate, ""), /\b(UPDATE|DELETE|INSERT)\b/, "no other data is changed");
  assert.match(db, /\{ key: "schema_round3_v1", sql: SCHEMA_ROUND3_DDL \}/);
});

// ---------------------------------------------------------------------------
// Coin minimums are refused, not charged
// ---------------------------------------------------------------------------

test("an amount below a coin's minimum is recognised", () => {
  assert.equal(isBelowCoinMinimum(0.1, 0.2083, "DOGE"), true);
  assert.equal(isBelowCoinMinimum(0.25, 0.2083, "DOGE"), false);
  assert.equal(isBelowCoinMinimum(0.5, 100_000, "BTC"), true, "500 satoshis is under 1000");
  assert.equal(isBelowCoinMinimum(1, 100_000, "BTC"), false);
  assert.equal(rawQuoteUnits(0.5, 100_000, "BTC"), 500n);
  assert.equal(quoteUnits(0.5, 100_000, "BTC").payAmountUnits, 1000n, "the raw quote helper still floors");
});

test("the refusal names the coin, its minimum and its dollar value", () => {
  assert.equal(
    coinMinimumMessage("DOGE", 0.2083),
    "This amount is too small to pay in DOGE (minimum 1 DOGE, about $0.21)."
  );
  assert.equal(
    coinMinimumMessage("BTC", 100_000),
    "This amount is too small to pay in BTC (minimum 0.00001 BTC, about $1.00)."
  );
  assert.equal(formatCoinMinimum("TRX"), "1 TRX");
  assert.equal(coinMinimumUsd("TRX", 0.25), 0.25);
  assert.equal(coinMinimumUsd("ETH", 3000), 0.01, "never shown as $0.00");
});

test("converting a too-small amount throws instead of rounding it up", async () => {
  const saved = globalThis.__payvifySpotPriceCache;
  globalThis.__payvifySpotPriceCache = new Map([["BTC", { usdPrice: 100_000, fetchedAt: Date.now() }]]);
  try {
    await assert.rejects(
      convertUsdToNativeAssetUnits({ usdAmount: 0.5, currency: "BTC" }),
      (err: unknown) =>
        err instanceof CoinAmountTooSmallError &&
        err.code === "AMOUNT_BELOW_COIN_MINIMUM" &&
        err.statusCode === 400 &&
        err.message === "This amount is too small to pay in BTC (minimum 0.00001 BTC, about $1.00)."
    );
    const ok = await convertUsdToNativeAssetUnits({ usdAmount: 25, currency: "BTC" });
    assert.equal(ok.payAmountUnits, 25_000n);
  } finally {
    globalThis.__payvifySpotPriceCache = saved;
  }
});

// ---------------------------------------------------------------------------
// The create path, against an in-memory database (no network, no real DB)
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;
const isOpen = (r: Row) => r.status === "pending" || r.status === "confirming";
const lower = (v: unknown) => String(v ?? "").toLowerCase();

/** Just enough of PostgreSQL for invoice creation: the statements it sends, the unique index it relies on. */
class FakeInvoiceDb {
  rows: Row[] = [];
  /** Rows another request wrote that this request's reads have not seen yet (a race). */
  hidden: Row[] = [];
  feeBalanceUsd = 0;
  /** The store owner's own fee-balance limit (users.fee_balance_limit_usd as text); null = the platform's. */
  feeLimitOverride: string | null = null;
  /** Columns of the store row that differ from `merchant` (read back by the checkout's actions). */
  storeChanges: Record<string, unknown> = {};
  inserts = 0;

  /** idx_invoices_open_amount_unique: open rows whose amount was made unique. */
  private inUniqueIndex(r: Row): boolean {
    return isOpen(r) && Number(r.micro_offset) > 0;
  }

  private clashes(row: Row): boolean {
    return [...this.rows, ...this.hidden].some(
      (o) =>
        o.id !== row.id &&
        this.inUniqueIndex(o) &&
        this.inUniqueIndex(row) &&
        o.network === row.network &&
        lower(o.merchant_wallet) === lower(row.merchant_wallet) &&
        o.currency === row.currency &&
        o.pay_amount_units === row.pay_amount_units
    );
  }

  private insert(sql: string, params: unknown[]) {
    this.inserts++;
    const columns = /\(([^)]*)\)\s*VALUES/i.exec(sql)![1].split(",").map((c) => c.trim());
    const values = /VALUES\s*\(([\s\S]*)\)\s*$/i.exec(sql)![1].split(",").map((v) => v.trim());
    const row: Row = {};
    columns.forEach((column, i) => {
      const token = values[i];
      if (/^\$\d+$/.test(token)) row[column] = params[Number(token.slice(1)) - 1];
      else if (token === "NULL") row[column] = null;
      else if (/^'.*'$/.test(token)) row[column] = token.slice(1, -1);
      else row[column] = Number(token);
    });
    row.customer_rail ??= 0;
    if (this.clashes(row)) {
      throw Object.assign(new Error(`duplicate key value violates unique constraint "${UNIQUE_AMOUNT_INDEX}"`), {
        code: "23505",
        constraint: UNIQUE_AMOUNT_INDEX,
        severity: "ERROR",
      });
    }
    this.rows.push(row);
  }

  async query(sqlRaw: string, params: unknown[] = []) {
    const sql = sqlRaw.replace(/\s+/g, " ").trim();
    const result = (rows: Row[]) => ({ rows, rowCount: rows.length });
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql)) return result([]);
    if (sql.startsWith("SELECT pg_advisory_xact_lock")) return result([{}]);
    if (sql.startsWith("UPDATE invoices SET status = 'expired'")) return result([]);
    if (sql.includes("SUM(amount_usd)") && sql.includes("FROM fee_ledger WHERE user_id = $1")) {
      return result([{ balance: String(this.feeBalanceUsd) }]);
    }
    if (sql === "SELECT fee_balance_limit_usd::text AS limit_usd FROM users WHERE id = $1") {
      return result(params[0] === merchant.user_id ? [{ limit_usd: this.feeLimitOverride }] : []);
    }
    if (sql.startsWith("SELECT pay_amount_units, status, settlement_mode, fee_percent FROM invoices")) {
      const [network, wallet, currency, excludeId, since] = params as string[];
      return result(
        this.rows
          .filter(
            (r) =>
              r.network === network &&
              lower(r.merchant_wallet) === lower(wallet) &&
              r.currency === currency &&
              r.id !== excludeId &&
              (isOpen(r) || (r.status === "expired" && String(r.expires_at) > since))
          )
          .map((r) => ({
            pay_amount_units: r.pay_amount_units,
            status: r.status,
            settlement_mode: r.settlement_mode,
            fee_percent: r.fee_percent ?? 0,
          }))
      );
    }
    if (sql.startsWith("SELECT * FROM invoices WHERE merchant_id = $1 AND order_id = $2")) {
      const [merchantId, orderId, now, network, currency, amountCurrency, open, amount, callbackUrl, successUrl, description, metadataJson] =
        params as [string, string, string, string | null, string | null, string, number, number, string | null, string | null, string | null, string | null];
      // The statement must compare the whole request.
      for (const column of ["callback_url", "success_url", "description", "metadata_json"]) {
        assert.ok(sql.includes(`${column} IS NOT DISTINCT FROM`), `the reuse query compares ${column}`);
      }
      const choice = sql.includes("AND customer_rail = 1");
      const match = this.rows
        .filter(
          (r) =>
            r.merchant_id === merchantId &&
            r.order_id === orderId &&
            r.status === "pending" &&
            String(r.expires_at) > now &&
            (r.kind ?? "payment") === "payment" &&
            Number(r.customer_rail ?? 0) === (choice ? 1 : 0) &&
            (choice
              ? (r.rail_network_filter ?? null) === network && (r.rail_currency_filter ?? null) === currency
              : r.network === network && r.currency === currency) &&
            (r.amount_currency ?? "USD") === amountCurrency &&
            Number(r.allow_open_amount) === open &&
            (open === 1 || Math.abs(Number(r.requested_amount ?? r.base_amount) - amount) < 0.005) &&
            (r.callback_url ?? null) === callbackUrl &&
            (r.success_url ?? null) === successUrl &&
            (r.description ?? null) === description &&
            (r.metadata_json ?? null) === metadataJson
        )
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      return result(match.slice(0, 1));
    }
    if (sql.startsWith("SELECT * FROM invoices WHERE id = $1")) {
      return result(this.rows.filter((r) => r.id === params[0]));
    }
    if (sql.startsWith("INSERT INTO invoices")) {
      this.insert(sqlRaw.replace(/\s+/g, " ").trim(), params);
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith("UPDATE invoices SET") && /WHERE id = \$\d+/.test(sql)) {
      return result(this.update(sql, params));
    }
    if (sql.startsWith("SELECT * FROM merchants WHERE id = $1")) {
      return result(params[0] === merchant.id ? [{ ...merchant, ...this.storeChanges }] : []);
    }
    if (sql.startsWith("SELECT user_id FROM merchants WHERE id = $1")) {
      return result(params[0] === merchant.id ? [{ user_id: merchant.user_id }] : []);
    }
    // Anything else (notifications) finds nothing.
    return result([]);
  }

  /** `UPDATE invoices SET a = $1, b = 'x', c = COALESCE($2, c) WHERE id = $3 AND ... [RETURNING *]`. */
  private update(sql: string, params: unknown[]): Row[] {
    const m = /^UPDATE invoices SET (.*) WHERE id = \$(\d+)(.*?)( RETURNING \*)?$/.exec(sql)!;
    const current = this.rows.find((r) => r.id === params[Number(m[2]) - 1]);
    if (!current) return [];
    const conditions = m[3];
    if (conditions.includes("status = 'pending'") && current.status !== "pending") return [];
    if (conditions.includes("customer_rail = 1") && Number(current.customer_rail) !== 1) return [];
    if (conditions.includes("tx_hash IS NULL") && current.tx_hash) return [];
    if (conditions.includes("allow_open_amount = 1") && Number(current.allow_open_amount) !== 1) return [];
    const assignments: string[] = [];
    let depth = 0;
    let part = "";
    for (const ch of m[1]) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === "," && depth === 0) {
        assignments.push(part.trim());
        part = "";
      } else part += ch;
    }
    if (part.trim()) assignments.push(part.trim());
    const next: Row = { ...current };
    for (const assignment of assignments) {
      const [column, expr] = assignment.split(/ = (.*)/s);
      const coalesce = /^COALESCE\(\$(\d+), \w+\)$/.exec(expr);
      if (coalesce) next[column] = params[Number(coalesce[1]) - 1] ?? current[column];
      else if (/^\$\d+$/.test(expr)) next[column] = params[Number(expr.slice(1)) - 1];
      else if (expr === "NULL") next[column] = null;
      else if (/^'.*'$/.test(expr)) next[column] = expr.slice(1, -1);
      else next[column] = Number(expr);
    }
    if (this.clashes(next)) {
      throw Object.assign(new Error(`duplicate key value violates unique constraint "${UNIQUE_AMOUNT_INDEX}"`), {
        code: "23505",
        constraint: UNIQUE_AMOUNT_INDEX,
        severity: "ERROR",
      });
    }
    Object.assign(current, next);
    return [current];
  }

  install() {
    const client = { query: (sql: string, params?: unknown[]) => this.query(sql, params), release: () => {} };
    (globalThis as Record<string, unknown>).__payvifyPgPool = { ...client, connect: async () => client };
    globalThis.__payvifyDbReady = true;
  }
}

const TRON_STORE = tronAddressFromHex("11".repeat(20))!;
const TRON_TREASURY = tronAddressFromHex("22".repeat(20))!;
const BTC_STORE = "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4";
const BTC_TREASURY = "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa";
// Real, well-known Solana addresses, used only as public keys.
const SOL_STORE = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const SOL_TREASURY = "HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH";

const merchant = {
  id: "mer_test",
  user_id: "usr_test",
  name: "Test Store",
  wallet_base: "",
  wallet_polygon: "",
  wallet_arbitrum: "",
  wallet_bsc: "",
  wallet_base_sepolia: "",
  solana_payout_address: "",
  bitcoin_payout_address: BTC_STORE,
  litecoin_payout_address: "LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9",
  dogecoin_payout_address: "D8ZEVbgf4yPs3MK8dMJJ7PpSyBKsbd66TX",
  tron_payout_address: TRON_STORE,
  callback_url: null,
  default_settlement_mode: "auto",
  allow_direct_settlement: 0,
};

const platformRow = {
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

async function withFakeWorld<T>(
  settings: Record<string, string>,
  work: (db: FakeInvoiceDb, inv: typeof import("../src/lib/invoices")) => Promise<T>
): Promise<T> {
  const { buildResolvedConfig } = await import("../src/lib/runtime-config");
  const inv = await import("../src/lib/invoices");
  const db = new FakeInvoiceDb();
  db.install();
  const savedFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error("Network access is disabled in this test.");
  }) as typeof fetch;
  globalThis.__payvifyRuntimeConfigCache = {
    expiresAt: Date.now() + 60_000,
    data: buildResolvedConfig(platformRow, settings),
  };
  globalThis.__payvifySpotPriceCache = new Map([
    ["BTC", { usdPrice: 100_000, fetchedAt: Date.now() }],
    ["TRX", { usdPrice: 0.25, fetchedAt: Date.now() }],
    ["EUR", { usdPrice: 1.1, fetchedAt: Date.now() }],
  ]);
  const originalError = console.error;
  console.error = () => {};
  try {
    return await work(db, inv);
  } finally {
    // Notifications run in the background; let them finish against the fake.
    const { drainDeferredTasks } = await import("../src/lib/defer");
    await drainDeferredTasks(5_000);
    console.error = originalError;
    globalThis.fetch = savedFetch;
    globalThis.__payvifyRuntimeConfigCache = undefined;
  }
}

const usdtOnTron = (order: string, amount = 25) =>
  ({ amount, currency: "USDT", network: "tron", order_id: order }) as never;

test("create: invoices for the same amount on one address never share an amount", async () => {
  await withFakeWorld({}, async (db, inv) => {
    const seen = new Set<string>();
    for (let i = 0; i < 5; i++) {
      const { invoice, responsePayload } = await inv.createInvoiceForMerchant(merchant as never, usdtOnTron(`ORD-${i}`));
      assert.equal(invoice.settlement_mode, "direct_p2p");
      assert.ok(Number(invoice.micro_offset) >= 11 && Number(invoice.micro_offset) <= 95 + 5, "the stablecoin window");
      assert.match(invoice.pay_amount, /^25\.\d{4}$/);
      assert.equal(parseUnits(invoice.pay_amount, 6).toString(), invoice.pay_amount_units, "shown equals expected");
      assert.equal(seen.has(invoice.pay_amount_units), false);
      seen.add(invoice.pay_amount_units);
      assert.equal(responsePayload.payment_instructions?.pay_amount, invoice.pay_amount);
    }
    const btc = [];
    for (let i = 0; i < 3; i++) {
      btc.push((await inv.createInvoiceForMerchant(merchant as never, { amount: 41.8, currency: "BTC", network: "bitcoin", order_id: `B-${i}` } as never)).invoice);
    }
    assert.deepEqual(btc.map((r) => r.pay_amount_units), ["41801", "41802", "41803"], "one satoshi apart, smallest first");
    assert.deepEqual(btc.map((r) => r.pay_amount), ["0.00041801", "0.00041802", "0.00041803"]);
    assert.deepEqual(btc.map((r) => Number(r.micro_offset)), [1, 2, 3]);
  });
});

test("create: a write that loses the race for an amount is retried with the next one", async () => {
  await withFakeWorld({}, async (db, inv) => {
    // Another request has just written 41801 and 41802, unseen by this one's read.
    db.hidden.push(
      { id: "inv_other1", network: "bitcoin", merchant_wallet: BTC_STORE, currency: "BTC", pay_amount_units: "41801", status: "pending", settlement_mode: "direct_p2p", micro_offset: 1 },
      { id: "inv_other2", network: "bitcoin", merchant_wallet: BTC_STORE, currency: "BTC", pay_amount_units: "41802", status: "pending", settlement_mode: "direct_p2p", micro_offset: 2 }
    );
    const { invoice } = await inv.createInvoiceForMerchant(merchant as never, { amount: 41.8, currency: "BTC", network: "bitcoin", order_id: "RACE" } as never);
    assert.equal(invoice.pay_amount_units, "41803");
    assert.equal(db.inserts, 3, "two refused writes, then the third amount");
  });
});

test("create: the same order asked for again returns the open invoice (API and dashboard only)", async () => {
  await withFakeWorld({}, async (db, inv) => {
    const first = await inv.createInvoiceForMerchant(merchant as never, usdtOnTron("WC-1001"), { reuseOpenOrderInvoice: true });
    assert.equal(first.reused, false);
    const again = await inv.createInvoiceForMerchant(merchant as never, usdtOnTron("WC-1001"), { reuseOpenOrderInvoice: true });
    assert.equal(again.reused, true);
    assert.equal(again.invoice.id, first.invoice.id);
    assert.deepEqual(again.responsePayload, first.responsePayload, "the same body shape");
    assert.equal(db.rows.length, 1);

    const otherAmount = await inv.createInvoiceForMerchant(merchant as never, usdtOnTron("WC-1001", 30), { reuseOpenOrderInvoice: true });
    assert.equal(otherAmount.reused, false, "a different amount is a new invoice");
    const otherCoin = await inv.createInvoiceForMerchant(merchant as never, { amount: 25, currency: "TRX", network: "tron", order_id: "WC-1001" } as never, { reuseOpenOrderInvoice: true });
    assert.equal(otherCoin.reused, false, "a different coin is a new invoice");
    const profile = await inv.createInvoiceForMerchant(merchant as never, usdtOnTron("WC-1001"));
    assert.equal(profile.reused, false, "callers that do not ask (public profile) always create");

    // Once the first invoice has expired, the order gets a new one.
    db.rows.find((r) => r.id === first.invoice.id)!.expires_at = new Date(Date.now() - 1000).toISOString();
    db.rows.find((r) => r.id === profile.invoice.id)!.status = "paid";
    const later = await inv.createInvoiceForMerchant(merchant as never, usdtOnTron("WC-1001"), { reuseOpenOrderInvoice: true });
    assert.equal(later.reused, false);
  });
});

test("create: an open invoice is returned again only for the same whole request (two shops on one key)", async () => {
  await withFakeWorld({}, async (_db, inv) => {
    const reuse = { reuseOpenOrderInvoice: true };
    const shopA = {
      amount: 25,
      currency: "USDT",
      network: "tron",
      order_id: "123",
      callback_url: "https://shop-a.example.com/payvify/webhook",
      success_url: "https://shop-a.example.com/thanks",
      description: "Order #123 at Shop A",
      metadata: { store_url: "https://shop-a.example.com" },
    };
    const first = await inv.createInvoiceForMerchant(merchant as never, shopA as never, reuse);
    const retry = await inv.createInvoiceForMerchant(merchant as never, { ...shopA } as never, reuse);
    assert.equal(retry.reused, true, "a retry of the same request gets the same invoice");
    assert.equal(retry.invoice.id, first.invoice.id);

    // Shop B uses the same key and has an order "123" for the same amount and coin.
    const shopB = {
      ...shopA,
      callback_url: "https://shop-b.example.com/payvify/webhook",
      success_url: "https://shop-b.example.com/thanks",
      description: "Order #123 at Shop B",
      metadata: { store_url: "https://shop-b.example.com" },
    };
    const b = await inv.createInvoiceForMerchant(merchant as never, shopB as never, reuse);
    assert.equal(b.reused, false, "another shop never gets the first shop's invoice");
    assert.notEqual(b.invoice.id, first.invoice.id);
    assert.equal(b.invoice.callback_url, shopB.callback_url);
    assert.equal(b.invoice.success_url, shopB.success_url);

    // One field that differs is enough.
    const changes: Array<Record<string, unknown>> = [
      { callback_url: "https://shop-c.example.com/payvify/webhook" },
      { success_url: "https://shop-a.example.com/other" },
      { description: "Order #123 at Shop A, second try" },
      { metadata: { store_url: "https://shop-a.example.com", attempt: 2 } },
      { metadata: undefined },
      { callback_url: undefined },
    ];
    for (const change of changes) {
      const other = await inv.createInvoiceForMerchant(merchant as never, { ...shopA, ...change } as never, reuse);
      assert.equal(other.reused, false, `a different ${Object.keys(change)[0]} makes a new invoice`);
    }

    // A request without callback_url means the store's default webhook URL.
    const storeWithDefault = { ...merchant, callback_url: "https://shop-a.example.com/payvify/webhook" };
    const plain = { ...shopA, order_id: "125", callback_url: undefined };
    const p1 = await inv.createInvoiceForMerchant(storeWithDefault as never, plain as never, reuse);
    assert.equal(p1.invoice.callback_url, storeWithDefault.callback_url);
    const p2 = await inv.createInvoiceForMerchant(storeWithDefault as never, { ...plain, callback_url: storeWithDefault.callback_url } as never, reuse);
    assert.equal(p2.reused, true, "the same webhook URL, stated or by default");

    // The customer's choice follows the same rule.
    const choiceA = { amount: 25, order_id: "124", callback_url: shopA.callback_url };
    const c1 = await inv.createInvoiceForMerchant(merchant as never, choiceA as never, reuse);
    const c1Again = await inv.createInvoiceForMerchant(merchant as never, choiceA as never, reuse);
    assert.equal(c1Again.reused, true);
    assert.equal(c1Again.invoice.id, c1.invoice.id);
    const c2 = await inv.createInvoiceForMerchant(merchant as never, { ...choiceA, callback_url: shopB.callback_url } as never, reuse);
    assert.equal(c2.reused, false);
  });
});

test("create: split-output Bitcoin invoices get unique amounts and shares", async () => {
  await withFakeWorld({ btc_fee_mode: "atomic_multi_output", treasury_bitcoin_address: BTC_TREASURY }, async (db, inv) => {
    const order = (id: string) => ({ amount: 200, currency: "BTC", network: "bitcoin", order_id: id }) as never;
    const a = (await inv.createInvoiceForMerchant(merchant as never, order("S-1"))).invoice;
    const b = (await inv.createInvoiceForMerchant(merchant as never, order("S-2"))).invoice;
    for (const row of [a, b]) {
      assert.equal(row.settlement_mode, "router_split", "the fee output is asked for");
      assert.equal(Number(row.fee_percent), 0.5);
      assert.equal(row.treasury_wallet, BTC_TREASURY);
    }
    // $200 at $100,000 is 200,000 sats; one satoshi apart, as in direct mode.
    assert.deepEqual([a.pay_amount_units, b.pay_amount_units], ["200001", "200002"]);
    assert.deepEqual([Number(a.micro_offset), Number(b.micro_offset)], [1, 2], "guarded by the open-amount index");

    // An open invoice asks for 199,003 sats in full. 200,003 sats would leave
    // the store a share of 199,003 beside the fee output, so it is skipped.
    db.rows.push({
      id: "inv_direct_btc",
      network: "bitcoin",
      merchant_wallet: BTC_STORE,
      currency: "BTC",
      pay_amount_units: "199003",
      status: "pending",
      settlement_mode: "direct_p2p",
      fee_percent: 0,
      micro_offset: 1,
    });
    const c = (await inv.createInvoiceForMerchant(merchant as never, order("S-3"))).invoice;
    assert.equal(c.pay_amount_units, "200004");
  });
});

/**
 * A FEE_BALANCE_DUE refusal on the checkout's own actions: the payer's text,
 * which says nothing about the store's balance or the limit set for it.
 */
const payerFeeRefusal = (ending: RegExp) => (err: unknown) =>
  err instanceof Error &&
  (err as { code?: string }).code === "FEE_BALANCE_DUE" &&
  /^This store cannot take payments in this coin right now\. /.test(err.message) &&
  ending.test(err.message) &&
  !/\$|limit|balance/i.test(err.message);

test("create: Bitcoin pauses at the fee-balance limit, even in split-output mode", async () => {
  await withFakeWorld({ btc_fee_mode: "atomic_multi_output", treasury_bitcoin_address: BTC_TREASURY }, async (db, inv) => {
    const btc = (order: string, amount = 200) => ({ amount, currency: "BTC", network: "bitcoin", order_id: order }) as never;
    const isFeeDue = (err: unknown) =>
      err instanceof Error && (err as { code?: string }).code === "FEE_BALANCE_DUE" && /^Bitcoin payments are paused/.test(err.message);
    // Under the limit the split-output invoice is made as usual.
    assert.equal((await inv.createInvoiceForMerchant(merchant as never, btc("G-1"))).invoice.settlement_mode, "router_split");
    db.feeBalanceUsd = 6;
    // The checkout's QR code pays the whole amount to the store, which is
    // accepted with the fee added to the balance: the fee output is not enforced.
    await assert.rejects(inv.createInvoiceForMerchant(merchant as never, btc("G-2")), isFeeDue);
    // A small amount whose fee is under the dust limit is priced direct: refused the same way.
    await assert.rejects(inv.createInvoiceForMerchant(merchant as never, btc("G-3", 50)), isFeeDue);
    // Nor is Bitcoin offered for the customer's choice.
    await assert.rejects(
      inv.createInvoiceForMerchant(merchant as never, { amount: 200, currency: "BTC", order_id: "G-4" } as never),
      (err: unknown) => (err as { code?: string }).code === "FEE_BALANCE_DUE"
    );
    // An open-amount link made before the limit takes no new Bitcoin amount;
    // the payer entering it is told what to do, not the store's balance.
    db.feeBalanceUsd = 0;
    const link = (await inv.createInvoiceForMerchant(merchant as never, { amount: 0, allow_open_amount: true, currency: "BTC", network: "bitcoin", order_id: "G-5" } as never)).invoice;
    db.feeBalanceUsd = 6;
    await assert.rejects(inv.lockOpenInvoiceAmount(link.id, 200), payerFeeRefusal(/Ask the store for another way to pay\.$/));
  });
});

test("create: when pricing drops the split, the fee-balance limit applies as for a direct payment", async () => {
  await withFakeWorld({ treasury_solana_address: SOL_TREASURY }, async (db, inv) => {
    globalThis.__payvifySpotPriceCache = new Map([["SOL", { usdPrice: 150, fetchedAt: Date.now() }]]);
    const store = { ...merchant, solana_payout_address: SOL_STORE };
    const sol = (order: string, amount: number) => ({ amount, currency: "SOL", network: "solana", order_id: order }) as never;
    db.feeBalanceUsd = 6;
    // $200 in SOL carries a fee above the rent-exempt minimum: the split stays,
    // the fee is taken on-chain, and the limit does not apply.
    const big = (await inv.createInvoiceForMerchant(store as never, sol("R-1", 200))).invoice;
    assert.equal(big.settlement_mode, "router_split");
    // The fee of $5 in SOL is below what a new account needs, and the treasury
    // account cannot be shown to hold it: the payment would go to the store in
    // full and add to the balance, so the limit refuses it.
    await assert.rejects(
      inv.createInvoiceForMerchant(store as never, sol("R-2", 5)),
      (err: unknown) => (err as { code?: string }).code === "FEE_BALANCE_DUE" && /^Solana payments are paused/.test((err as Error).message)
    );
    db.feeBalanceUsd = 0;
    const small = (await inv.createInvoiceForMerchant(store as never, sol("R-3", 5))).invoice;
    assert.equal(small.settlement_mode, "direct_p2p", "under the limit it is made, without the split");
  });
});

test("create: a fee payment on Solana gets a unique four-decimal amount", async () => {
  await withFakeWorld({ treasury_solana_address: SOL_TREASURY }, async (_db, inv) => {
    const fee = (order: string, who: typeof merchant) =>
      inv.createInvoiceForMerchant(who as never, { amount: 5, currency: "USDC", network: "solana", order_id: order } as never, { feeSettlement: true });
    const otherMerchant = { ...merchant, id: "mer_other", user_id: "usr_other" };
    const a = (await fee("FEE-A", merchant)).invoice;
    const b = (await fee("FEE-B", otherMerchant)).invoice;
    for (const row of [a, b]) {
      assert.equal(row.kind, "fee_settlement");
      assert.equal(row.merchant_wallet, SOL_TREASURY, "paid into the platform's address");
      assert.equal(row.settlement_mode, "direct_p2p");
      assert.match(row.pay_amount, /^5\.\d{4}$/);
      assert.equal(parseUnits(row.pay_amount, 6).toString(), row.pay_amount_units, "shown equals expected");
      assert.ok(Number(row.micro_offset) > 0, "guarded by the open-amount index");
    }
    assert.notEqual(a.pay_amount_units, b.pay_amount_units, "two merchants who owe $5.00 send different amounts");

    // A store's own Solana invoice keeps its plain amount: the payment carries the reference key.
    const store = { ...merchant, solana_payout_address: SOL_STORE };
    const own = (await inv.createInvoiceForMerchant(store as never, { amount: 5, currency: "USDC", network: "solana", order_id: "S-1" } as never)).invoice;
    assert.equal(own.pay_amount, "5.00");
    assert.equal(Number(own.micro_offset), 0);
  });
});

test("create: a fixed invoice in euros stores and returns the amount it was asked for", async () => {
  await withFakeWorld({}, async (_db, inv) => {
    const { invoice, responsePayload } = await inv.createInvoiceForMerchant(
      merchant as never,
      { amount: 20, amount_currency: "EUR", currency: "USDT", network: "tron", order_id: "EU-7" } as never
    );
    assert.equal(invoice.amount_currency, "EUR");
    assert.equal(invoice.requested_amount, 20);
    assert.equal(invoice.base_amount, 22, "20 EUR at 1.10");
    assert.equal((responsePayload as { amount_currency?: string }).amount_currency, "EUR");
    assert.equal((responsePayload as { requested_amount?: number }).requested_amount, 20);
  });
});

test("create: a coin switched off, a coin's own limits and a coin's minimum are refused", async () => {
  await withFakeWorld(
    { disabled_rails_json: '["tron:TRX"]', rail_limits_json: '{"litecoin:LTC":{"minUsd":10}}' },
    async (_db, inv) => {
      await assert.rejects(
        inv.createInvoiceForMerchant(merchant as never, { amount: 25, currency: "TRX", network: "tron", order_id: "P1" } as never),
        (err: unknown) =>
          err instanceof inv.CheckoutPausedError &&
          err.code === "COIN_PAUSED" &&
          err.message === "TRX on TRON Mainnet is paused by the platform. Choose another coin."
      );
      await assert.rejects(
        inv.createInvoiceForMerchant(merchant as never, { amount: 5, currency: "LTC", network: "litecoin", order_id: "P2" } as never),
        (err: unknown) =>
          err instanceof inv.InvoiceLimitError &&
          err.code === "AMOUNT_BELOW_RAIL_MINIMUM" &&
          err.message === "This amount is below the $10.00 minimum for LTC on Litecoin Mainnet."
      );
      await assert.rejects(
        inv.createInvoiceForMerchant(merchant as never, { amount: 0.5, currency: "BTC", network: "bitcoin", order_id: "P3" } as never),
        (err: unknown) =>
          err instanceof CoinAmountTooSmallError &&
          err.message === "This amount is too small to pay in BTC (minimum 0.00001 BTC, about $1.00)."
      );
      await assert.rejects(
        inv.createInvoiceForMerchant(merchant as never, { ...(usdtOnTron("P4") as Record<string, unknown>), metadata: { note: "x".repeat(5000) } } as never),
        /metadata is larger than 4000 characters/
      );
    }
  );
});

test("create: the fee balance is paid in USDT on TRON into the platform's address", async () => {
  await withFakeWorld({ treasury_tron_address: TRON_TREASURY }, async (_db, inv) => {
    const { invoice } = await inv.createInvoiceForMerchant(
      merchant as never,
      { amount: 5.2, currency: "USDT", network: "tron", order_id: "FEE-1" } as never,
      { feeSettlement: true }
    );
    assert.equal(invoice.kind, "fee_settlement");
    assert.equal(invoice.merchant_wallet, TRON_TREASURY);
    assert.equal(Number(invoice.fee_percent), 0);
    assert.equal(invoice.callback_url, null);
    assert.ok(Number(invoice.micro_offset) > 0, "matched by amount on the treasury, so made unique");
    await assert.rejects(
      inv.createInvoiceForMerchant(merchant as never, { amount: 5, currency: "LTC", network: "litecoin", order_id: "FEE-2" } as never, { feeSettlement: true }),
      /The fee balance is paid in USDC or USDT on Base, Polygon, Arbitrum, BNB Smart Chain or Solana, or in USDT on TRON\./
    );
    await assert.rejects(
      inv.createInvoiceForMerchant(merchant as never, { amount: 5, currency: "TRX", network: "tron", order_id: "FEE-3" } as never, { feeSettlement: true }),
      /The fee balance is paid in USDC or USDT/
    );
  });
  await withFakeWorld({}, async (_db, inv) => {
    await assert.rejects(
      inv.createInvoiceForMerchant(merchant as never, { amount: 5, currency: "USDT", network: "tron", order_id: "FEE-4" } as never, { feeSettlement: true }),
      /Fee payments are not available on TRON Mainnet right now\. Choose another network\./
    );
  });
});

test("create: the customer is offered only coins that can take this invoice now", async () => {
  await withFakeWorld(
    { disabled_rails_json: '["tron:TRX"]', rail_limits_json: '{"dogecoin:DOGE":{"maxUsd":20}}' },
    async (db, inv) => {
      const offeredFor = async (amount: number, order: string) => {
        const { responsePayload } = await inv.createInvoiceForMerchant(merchant as never, { amount, order_id: order } as never);
        return (responsePayload as { customer_choice: { offered: Array<{ network: string; currency: string }> } })
          .customer_choice.offered.map((r) => `${r.network}:${r.currency}`);
      };
      // TRX is switched off; DOGE's own maximum is $20; LTC has no cached price (unknown, so kept).
      assert.deepEqual(await offeredFor(25, "C1"), ["bitcoin:BTC", "litecoin:LTC", "tron:USDT"]);
      // $0.60 is under Bitcoin's 1000-satoshi minimum at $100,000.
      assert.deepEqual(await offeredFor(0.6, "C2"), ["litecoin:LTC", "dogecoin:DOGE", "tron:USDT"]);
      // At the fee-balance limit only rails that take the fee on-chain remain: none here.
      db.feeBalanceUsd = 6;
      await assert.rejects(
        inv.createInvoiceForMerchant(merchant as never, { amount: 25, order_id: "C3" } as never),
        (err: unknown) => err instanceof Error && (err as { code?: string }).code === "FEE_BALANCE_DUE"
      );
    }
  );
});

/** A FEE_BALANCE_DUE refusal whose message names this limit, e.g. "$25.00". */
const feeDueAt = (limitText: string, rail = /./) => (err: unknown) =>
  err instanceof Error &&
  (err as { code?: string }).code === "FEE_BALANCE_DUE" &&
  rail.test(err.message) &&
  err.message.includes(`(limit ${limitText})`);

test("create: the account's own fee-balance limit decides when fee-less rails pause", async () => {
  await withFakeWorld({}, async (db, inv) => {
    // $6 owed: over the $5 default.
    db.feeBalanceUsd = 6;
    await assert.rejects(
      inv.createInvoiceForMerchant(merchant as never, usdtOnTron("L-1")),
      feeDueAt("$5.00", /^TRON payments are paused/)
    );
    // Payvify sets $25 for this account: open again at once.
    db.feeLimitOverride = "25.00";
    const open = (await inv.createInvoiceForMerchant(merchant as never, usdtOnTron("L-2"))).invoice;
    assert.equal(open.status, "pending");
    const link = (
      await inv.createInvoiceForMerchant(
        merchant as never,
        { amount: 0, allow_open_amount: true, currency: "BTC", network: "bitcoin", order_id: "L-3" } as never
      )
    ).invoice;
    // At its own limit: refused, naming that limit, for a fixed coin and for the customer's choice.
    db.feeBalanceUsd = 25;
    await assert.rejects(
      inv.createInvoiceForMerchant(merchant as never, usdtOnTron("L-4")),
      feeDueAt("$25.00", /^TRON payments are paused/)
    );
    await assert.rejects(
      inv.createInvoiceForMerchant(merchant as never, { amount: 25, order_id: "L-5" } as never),
      feeDueAt("$25.00")
    );
    // A payment link opened before takes no new amount on a paused rail either,
    // and its payer is not told the limit Payvify set for this account.
    await assert.rejects(inv.lockOpenInvoiceAmount(link.id, 200), payerFeeRefusal(/Ask the store for another way to pay\.$/));
    // Lowered below the balance: paused at once.
    db.feeBalanceUsd = 3;
    db.feeLimitOverride = "2.00";
    await assert.rejects(inv.createInvoiceForMerchant(merchant as never, usdtOnTron("L-6")), feeDueAt("$2.00"));
    // Back to the platform default: $3 is under $5.
    db.feeLimitOverride = null;
    assert.equal((await inv.createInvoiceForMerchant(merchant as never, usdtOnTron("L-7"))).invoice.status, "pending");
    // Invoices already made are never touched by a limit change.
    const kept = db.rows.find((r) => r.id === open.id)!;
    assert.equal(kept.status, "pending");
    assert.equal(kept.pay_amount_units, open.pay_amount_units);
  });
});

test("create: the platform-wide limit applies to accounts without their own", async () => {
  await withFakeWorld({ fee_balance_limit_usd: "10" }, async (db, inv) => {
    db.feeBalanceUsd = 9.99;
    assert.equal((await inv.createInvoiceForMerchant(merchant as never, usdtOnTron("P-1"))).invoice.status, "pending");
    db.feeBalanceUsd = 10;
    await assert.rejects(inv.createInvoiceForMerchant(merchant as never, usdtOnTron("P-2")), feeDueAt("$10.00"));
    // The account's own limit still wins over the platform's.
    db.feeLimitOverride = "15.00";
    assert.equal((await inv.createInvoiceForMerchant(merchant as never, usdtOnTron("P-3"))).invoice.status, "pending");
  });
});

test("rail lock: the customer's choice gets a unique amount and the coin's limits", async () => {
  await withFakeWorld({ rail_limits_json: '{"litecoin:LTC":{"minUsd":50}}' }, async (db, inv) => {
    const a = (await inv.createInvoiceForMerchant(merchant as never, { amount: 41.8, order_id: "U-1" } as never)).invoice;
    const b = (await inv.createInvoiceForMerchant(merchant as never, { amount: 41.8, order_id: "U-2" } as never)).invoice;
    const lockedA = await inv.lockInvoiceRail(a.id, "bitcoin", "BTC");
    assert.equal(lockedA.pay_amount_units, "41801");
    // Choosing again keeps its own amount free for itself.
    assert.equal((await inv.lockInvoiceRail(a.id, "bitcoin", "BTC")).pay_amount_units, "41801");
    // A concurrent invoice took 41802 without this request seeing it: retried.
    db.hidden.push({ id: "inv_hidden", network: "bitcoin", merchant_wallet: BTC_STORE, currency: "BTC", pay_amount_units: "41802", status: "pending", settlement_mode: "direct_p2p", micro_offset: 2 });
    const lockedB = await inv.lockInvoiceRail(b.id, "bitcoin", "BTC");
    assert.equal(lockedB.pay_amount_units, "41803");
    assert.equal(lockedB.pay_amount, "0.00041803");
    // The coin's own minimum applies when the customer chooses it.
    await assert.rejects(
      inv.lockInvoiceRail(b.id, "litecoin", "LTC"),
      /This amount is below the \$50\.00 minimum for LTC on Litecoin Mainnet\./
    );
  });
  await withFakeWorld({ disabled_rails_json: '["bitcoin:BTC"]' }, async (_db, inv) => {
    const c = (await inv.createInvoiceForMerchant(merchant as never, { amount: 41.8, order_id: "U-3" } as never)).invoice;
    await assert.rejects(
      inv.lockInvoiceRail(c.id, "bitcoin", "BTC"),
      (err: unknown) => err instanceof inv.CheckoutPausedError && err.code === "COIN_PAUSED"
    );
  });
});

test("rail lock: a coin paused by the fee balance is refused with the payer's text, never the store's balance or limit", async () => {
  await withFakeWorld({ treasury_solana_address: SOL_TREASURY }, async (db, inv) => {
    globalThis.__payvifySpotPriceCache?.set("SOL", { usdPrice: 150, fetchedAt: Date.now() });
    db.storeChanges = { solana_payout_address: SOL_STORE };
    const store = { ...merchant, ...db.storeChanges };
    // Made while nothing is owed; the customer chooses the coin on the checkout.
    const big = (await inv.createInvoiceForMerchant(store as never, { amount: 200, order_id: "PR-1" } as never)).invoice;
    const small = (await inv.createInvoiceForMerchant(store as never, { amount: 5, order_id: "PR-2" } as never)).invoice;
    // Payvify set a private $25 limit for this account, and it is reached.
    db.feeLimitOverride = "25.00";
    db.feeBalanceUsd = 25;
    // Bitcoin never takes the fee on-chain: refused when it is chosen.
    await assert.rejects(inv.lockInvoiceRail(big.id, "bitcoin", "BTC"), payerFeeRefusal(/Choose another coin\.$/));
    // Solana takes the fee on-chain on $200, so it can still be chosen.
    assert.equal((await inv.lockInvoiceRail(big.id, "solana", "SOL")).settlement_mode, "router_split");
    // On $5 the fee is below what a new Solana account needs, so the payment
    // would carry none: refused once priced, with the same payer's text.
    await assert.rejects(inv.lockInvoiceRail(small.id, "solana", "SOL"), payerFeeRefusal(/Choose another coin\.$/));

    // An open amount whose coin the customer chose before the limit was reached.
    db.feeBalanceUsd = 0;
    const open = (await inv.createInvoiceForMerchant(store as never, { amount: 0, allow_open_amount: true, order_id: "PR-3" } as never)).invoice;
    await inv.lockInvoiceRail(open.id, "bitcoin", "BTC");
    db.feeBalanceUsd = 25;
    await assert.rejects(inv.lockOpenInvoiceAmount(open.id, 200), payerFeeRefusal(/Choose another coin\.$/));
  });
});

test("open amount: the amount entered is checked against the coin and made unique", async () => {
  await withFakeWorld({ rail_limits_json: '{"bitcoin:BTC":{"maxUsd":100}}' }, async (_db, inv) => {
    const link = (await inv.createInvoiceForMerchant(merchant as never, { amount: 0, allow_open_amount: true, currency: "BTC", network: "bitcoin", order_id: "L-1" } as never)).invoice;
    assert.equal(link.pay_amount_units, "0");
    assert.equal(Number(link.micro_offset), 0, "outside the unique index until the amount is set");
    await assert.rejects(
      inv.lockOpenInvoiceAmount(link.id, 150),
      /This amount is above the \$100\.00 maximum for BTC on Bitcoin Mainnet\./
    );
    await assert.rejects(inv.lockOpenInvoiceAmount(link.id, 0.6), /too small to pay in BTC/);
    const locked = await inv.lockOpenInvoiceAmount(link.id, 41.8);
    assert.equal(locked.pay_amount_units, "41801");
    assert.equal(Number(locked.allow_open_amount), 0);
    assert.equal(locked.requested_amount, 41.8);
    assert.equal(locked.amount_currency, "USD");
  });
  await withFakeWorld({ disabled_rails_json: '["tron:TRX"]' }, async (_db, inv) => {
    const link = (await inv.createInvoiceForMerchant(merchant as never, { amount: 0, allow_open_amount: true, currency: "USDT", network: "tron", order_id: "L-2" } as never)).invoice;
    const { buildResolvedConfig } = await import("../src/lib/runtime-config");
    // The operator switches USDT on TRON off after the link was made.
    globalThis.__payvifyRuntimeConfigCache = {
      expiresAt: Date.now() + 60_000,
      data: buildResolvedConfig(platformRow, { disabled_rails_json: '["tron:USDT"]' }),
    };
    await assert.rejects(
      inv.lockOpenInvoiceAmount(link.id, 20),
      (err: unknown) =>
        err instanceof inv.CheckoutPausedError &&
        err.code === "COIN_PAUSED" &&
        err.message === "USDT on TRON Mainnet is paused by the platform. Choose another coin."
    );
  });
});

test("price availability is known from the cache alone", () => {
  const now = 1_000_000_000;
  assert.deepEqual(classifyCachedPrice({ cached: { usdPrice: 2, fetchedAt: now - 5_000 }, failedAt: undefined, now }), {
    status: "known",
    usdPrice: 2,
  });
  assert.deepEqual(
    classifyCachedPrice({ cached: { usdPrice: 2, fetchedAt: now - 9 * 60_000 }, failedAt: now - 1_000, now }),
    { status: "known", usdPrice: 2 },
    "a stale price within the fallback window is still usable"
  );
  assert.deepEqual(classifyCachedPrice({ cached: undefined, failedAt: now - 30_000, now }), { status: "unavailable" });
  assert.deepEqual(classifyCachedPrice({ cached: undefined, failedAt: now - 5 * 60_000, now }), { status: "unknown" });
  assert.deepEqual(classifyCachedPrice({ cached: undefined, failedAt: undefined, now }), { status: "unknown" });
  assert.deepEqual(peekSpotPrice("USDT"), { status: "known", usdPrice: 1 });
});
