import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import {
  ACCOUNTS_AT_FEE_LIMIT_COUNT_SQL,
  DEFAULT_DIRECTORY_QUERY,
  DEFAULT_FEE_LIMIT_PREVIEW_SQL,
  DETAIL_SQL,
  DIRECTORY_KPI_SQL,
  FEE_BALANCES_SQL,
  FeeBalanceLimitUsdSchema,
  LOGIN_FAILURE_EVENTS,
  LOGIN_SUCCESS_EVENTS,
  MERCHANT_ACTIONS,
  MERCHANT_ACTION_AUDIT,
  MERCHANT_TIMELINE_EVENTS,
  MerchantActionSchema,
  PAYOUT_ADDRESS_FIELDS,
  actionNeedsStepUp,
  auditTargetMentions,
  buildInvoiceListQueries,
  buildMerchantDirectoryQueries,
  checkMerchantActionAllowed,
  checkPayoutAddress,
  checkStatusChange,
  classifyLoginEvent,
  cleanSearchText,
  conversionRate,
  countFailedLoginsSince,
  describeActionError,
  directoryHref,
  effectiveFeeLimitSql,
  effectiveInvoiceStatus,
  escapeLikePattern,
  feeLimitAuditDetails,
  feeLimitSettingIsUnusable,
  formatPercent,
  formatUsd,
  formatUtc,
  hasWholeCents,
  invoiceStateSql,
  isFeeLimitKnown,
  latestSignIn,
  maskEmail,
  merchantAuditTarget,
  merchantTimelineDetails,
  noteFromDetailsJson,
  openingBalanceBefore,
  pageCount,
  parseInvoiceFilters,
  parseMerchantDirectoryQuery,
  planPlatformFeeLimitSave,
  roundLimitUsd,
  shortenMiddle,
  storeAuditTarget,
  storedFeeLimitUsd,
  summarizeLoginIps,
  webhookEventName,
  withRunningBalance,
  type MerchantActionInput,
  type MerchantDetail,
} from "../src/lib/admin-merchant-detail";
import { FEE_BALANCE_LIMIT_MAX_USD, FEE_BALANCE_LIMIT_MIN_USD, describeFeeBalance } from "../src/lib/fee-ledger";
import {
  describeDefaultFeeLimitDrop,
  describeLimitEffect,
  feeLimitInputText,
  formatLimitUsd,
  lowersFeeLimit,
  parseFeeLimitInput,
} from "../src/components/admin-merchants/fee-limit";
import { AdminActionProvider } from "../src/components/admin-merchants/AdminActionProvider";
import { FeeLedgerSection, feeLimitHint } from "../src/components/admin-merchants/detail/LedgerSections";
import { OverviewSection } from "../src/components/admin-merchants/detail/OverviewSections";
import { MerchantHeader } from "../src/components/admin-merchants/detail/MerchantHeader";
import { StoresSection } from "../src/components/admin-merchants/detail/StoresSection";

// ---------------------------------------------------------------------------
// Directory filters
// ---------------------------------------------------------------------------

test("an empty URL gives the default directory query", () => {
  assert.deepEqual(parseMerchantDirectoryQuery({}), DEFAULT_DIRECTORY_QUERY);
  assert.deepEqual(parseMerchantDirectoryQuery(undefined), DEFAULT_DIRECTORY_QUERY);
});

test("directory filters accept only known values", () => {
  const q = parseMerchantDirectoryQuery({
    q: "  shop  ",
    status: "banned",
    role: "super_admin",
    twofa: "off",
    whitelabel: "yes",
    fee: "at_limit",
    sort: "last_login",
    page: "3",
  });
  assert.deepEqual(q, {
    q: "shop",
    status: "banned",
    role: "super_admin",
    twofa: "off",
    whitelabel: "yes",
    fee: "at_limit",
    sort: "last_login",
    page: 3,
  });
  const junk = parseMerchantDirectoryQuery({
    status: "deleted",
    role: "root",
    twofa: "maybe",
    whitelabel: "1",
    fee: "huge",
    sort: "random()",
  });
  assert.equal(junk.status, "");
  assert.equal(junk.role, "");
  assert.equal(junk.twofa, "");
  assert.equal(junk.whitelabel, "");
  assert.equal(junk.fee, "");
  assert.equal(junk.sort, "newest");
});

test("the page number is a positive integer, anything else is page 1", () => {
  for (const raw of ["0", "-2", "abc", "2.5", "1e3", "", "9999999"]) {
    const page = parseMerchantDirectoryQuery({ page: raw }).page;
    assert.ok(page >= 1, `page for ${raw}`);
    if (raw !== "0") assert.equal(page, 1, `page for ${raw}`);
  }
  assert.equal(parseMerchantDirectoryQuery({ page: "0" }).page, 1);
  assert.equal(parseMerchantDirectoryQuery({ page: "12" }).page, 12);
  // A repeated param uses its first value.
  assert.equal(parseMerchantDirectoryQuery({ page: ["4", "9"] }).page, 4);
});

test("search text is one trimmed line of at most 120 characters", () => {
  assert.equal(cleanSearchText("a\u0000b\n\tc   d"), "a b c d");
  assert.equal(cleanSearchText("x".repeat(300)).length, 120);
  assert.equal(parseMerchantDirectoryQuery({ q: ["first", "second"] }).q, "first");
});

test("LIKE wildcards in a search are matched literally", () => {
  assert.equal(escapeLikePattern("100%_\\"), "100\\%\\_\\\\");
  assert.equal(escapeLikePattern("usr_abc"), "usr\\_abc");
  assert.equal(escapeLikePattern("plain"), "plain");
});

test("the directory SQL carries every value as a parameter", () => {
  const evil = "x' OR 1=1 --";
  const built = buildMerchantDirectoryQueries({
    ...DEFAULT_DIRECTORY_QUERY,
    q: evil,
    status: "active",
    role: "merchant",
    fee: "at_limit",
    page: 3,
  });
  assert.ok(!built.list.sql.includes(evil));
  assert.ok(!built.count.sql.includes(evil));
  assert.deepEqual(built.list.params[0], [...LOGIN_SUCCESS_EVENTS]);
  assert.equal(built.list.params[1], `%${escapeLikePattern(evil)}%`);
  assert.equal(built.list.params[2], "active");
  assert.equal(built.list.params[3], "merchant");
  assert.equal(built.list.params[4], 5);
  // LIMIT and OFFSET come last and only in the page query.
  assert.deepEqual(built.list.params.slice(-2), [50, 100]);
  assert.equal(built.offset, 100);
  assert.equal(built.count.params.length, built.list.params.length - 2);
  assert.match(built.list.sql, /LIMIT \$6 OFFSET \$7$/);
  // The search covers the username, the id, the default wallet and every store column.
  for (const column of ["u.username", "u.id", "u.default_payout_wallet", "ms.name", "ms.id", ...PAYOUT_ADDRESS_FIELDS.map((f) => `ms.${f.field}`)]) {
    assert.ok(built.list.sql.includes(`${column} ILIKE $2`), column);
  }
});

test("directory filters and sorts map to the right clauses", () => {
  const sql = (overrides: Partial<typeof DEFAULT_DIRECTORY_QUERY>) =>
    buildMerchantDirectoryQueries({ ...DEFAULT_DIRECTORY_QUERY, ...overrides }).list.sql;
  assert.match(sql({ twofa: "on" }), /COALESCE\(u\.two_fa_enabled, 0\) = 1/);
  assert.match(sql({ twofa: "off" }), /COALESCE\(u\.two_fa_enabled, 0\) <> 1/);
  assert.match(sql({ whitelabel: "yes" }), /whitelabel_stores, 0\) > 0/);
  assert.match(sql({ whitelabel: "no" }), /whitelabel_stores, 0\) = 0/);
  assert.match(sql({ fee: "owing" }), /ROUND\(COALESCE\(f\.fee_balance, 0\), 2\) > 0/);
  assert.match(sql({ sort: "volume" }), /ORDER BY COALESCE\(p\.settled_usd, 0\) DESC/);
  assert.match(sql({ sort: "invoices" }), /ORDER BY COALESCE\(p\.paid_count, 0\) DESC/);
  assert.match(sql({ sort: "last_login" }), /ORDER BY l\.last_login_at DESC NULLS LAST/);
  assert.match(sql({}), /ORDER BY u\.created_at DESC/);
  assert.doesNotMatch(sql({}), /WHERE u\./);
  // Settled volume leaves out fee payments and the test network.
  assert.match(sql({}), /fee_settlement/);
  assert.match(sql({}), /base_sepolia/);
  // Accounts at their limit are counted in cents against their own limit, else the default ($1).
  assert.match(DIRECTORY_KPI_SQL, /ROUND\(SUM\(amount_usd\), 2\) AS balance/);
  assert.ok(DIRECTORY_KPI_SQL.includes(`b.balance >= ${effectiveFeeLimitSql("lu", "$1")}`));
  assert.match(DIRECTORY_KPI_SQL, /fee_balance_limit_usd IS NOT NULL\)::int AS custom_fee_limits/);
});

test("the fee limit filter compares each account with its own limit, and custom limits can be listed", () => {
  const atLimit = buildMerchantDirectoryQueries({ ...DEFAULT_DIRECTORY_QUERY, fee: "at_limit" }, { feeLimitUsd: 12.5 });
  assert.ok(
    atLimit.list.sql.includes(`ROUND(COALESCE(f.fee_balance, 0), 2) >= ${effectiveFeeLimitSql("u", "$2")}`),
    "in cents, against the account's own limit or the default"
  );
  assert.equal(atLimit.list.params[1], 12.5, "the platform default travels as a parameter");
  assert.ok(atLimit.count.sql.includes(effectiveFeeLimitSql("u", "$2")), "the count uses the same rule");
  // Without the option, the built-in default.
  assert.equal(buildMerchantDirectoryQueries({ ...DEFAULT_DIRECTORY_QUERY, fee: "at_limit" }).list.params[1], 5);
  const custom = buildMerchantDirectoryQueries({ ...DEFAULT_DIRECTORY_QUERY, fee: "custom_limit" });
  assert.match(custom.list.sql, /u\.fee_balance_limit_usd IS NOT NULL/);
  assert.equal(custom.count.params.length, 1, "no parameter beyond the sign-in events");
  assert.equal(parseMerchantDirectoryQuery({ fee: "custom_limit" }).fee, "custom_limit");
  assert.equal(directoryHref({ ...DEFAULT_DIRECTORY_QUERY, fee: "custom_limit" }), "/admin/merchants?fee=custom_limit");
  // Every row carries the account's own limit (text, so no digit is lost), never a secret.
  assert.match(atLimit.list.sql, /u\.fee_balance_limit_usd::text AS fee_limit_override/);
});

test("accounts at their limit are counted the same way everywhere", () => {
  // The default only when the account has no limit of its own (GREATEST would
  // turn a NULL into $1), and the account's own kept within $1 to $100,000 as
  // the gate keeps it (clampFeeBalanceLimit).
  assert.equal(
    effectiveFeeLimitSql("u", "$3"),
    "CASE WHEN u.fee_balance_limit_usd IS NULL THEN $3::numeric ELSE LEAST(GREATEST(u.fee_balance_limit_usd, 1), 100000) END"
  );
  assert.doesNotMatch(effectiveFeeLimitSql("u", "$3"), /COALESCE/);
  assert.equal(FEE_BALANCES_SQL, "SELECT user_id, ROUND(SUM(amount_usd), 2) AS balance FROM fee_ledger GROUP BY user_id");
  assert.ok(ACCOUNTS_AT_FEE_LIMIT_COUNT_SQL.includes(`FROM (${FEE_BALANCES_SQL}) b`));
  assert.match(ACCOUNTS_AT_FEE_LIMIT_COUNT_SQL, /LEFT JOIN users lu ON lu\.id = b\.user_id/, "a deleted account counts against the default");
  assert.ok(ACCOUNTS_AT_FEE_LIMIT_COUNT_SQL.endsWith(`WHERE b.balance >= ${effectiveFeeLimitSql("lu", "$1")}`));
  assert.match(ACCOUNTS_AT_FEE_LIMIT_COUNT_SQL, /^SELECT COUNT\(\*\)::int AS at_limit/);
});

test("the confirmation before a lower platform default counts only the accounts that follow it", () => {
  assert.ok(DEFAULT_FEE_LIMIT_PREVIEW_SQL.includes(`FROM (${FEE_BALANCES_SQL}) b`), "balances rounded to the cent");
  assert.match(DEFAULT_FEE_LIMIT_PREVIEW_SQL, /COUNT\(\*\) FILTER \(WHERE b\.balance >= \$1::numeric\)::int AS at_limit_now/);
  assert.match(DEFAULT_FEE_LIMIT_PREVIEW_SQL, /COUNT\(\*\) FILTER \(WHERE b\.balance >= \$2::numeric\)::int AS at_limit_after/);
  assert.match(DEFAULT_FEE_LIMIT_PREVIEW_SQL, /LEFT JOIN users lu ON lu\.id = b\.user_id\nWHERE lu\.fee_balance_limit_usd IS NULL$/);
  assert.match(DEFAULT_FEE_LIMIT_PREVIEW_SQL, /^SELECT\b/);

  assert.equal(lowersFeeLimit(10, 9.99), true);
  assert.equal(lowersFeeLimit(10, 10), false);
  assert.equal(lowersFeeLimit(5, 12.5), false);
  assert.equal(lowersFeeLimit(0.1 + 0.2, 0.3), false, "compared in cents");

  const paused = describeDefaultFeeLimitDrop({ currentLimitUsd: 10, proposedLimitUsd: 1, preview: { atLimitNow: 2, atLimitAfter: 9 } });
  assert.equal(
    paused,
    "7 accounts that follow the default owe at least $1.00 but less than $10.00. Within 15 seconds their Bitcoin, Litecoin, Dogecoin, TRON, native ETH, POL and BNB, and direct transfers, and their white-label branding pause until they pay. 2 accounts are already paused at the $10.00 limit."
  );
  assert.match(
    describeDefaultFeeLimitDrop({ currentLimitUsd: 10, proposedLimitUsd: 5, preview: { atLimitNow: 0, atLimitAfter: 1 } }),
    /^1 account that follows the default owes at least \$5\.00 but less than \$10\.00\. Within 15 seconds its Bitcoin, .*, and its white-label branding pause until it pays\.$/
  );
  assert.equal(
    describeDefaultFeeLimitDrop({ currentLimitUsd: 10, proposedLimitUsd: 9, preview: { atLimitNow: 1, atLimitAfter: 1 } }),
    "No account that follows the default owes at least $9.00 but less than $10.00, so this change pauses none. 1 account is already paused at the $10.00 limit."
  );
  assert.match(
    describeDefaultFeeLimitDrop({ currentLimitUsd: 10, proposedLimitUsd: 2, preview: null }),
    /^How many accounts this pauses could not be read just now\. Every account that follows the default and owes \$2\.00 or more is paused within 15 seconds/
  );
});

test("directory links keep the filters and leave defaults out", () => {
  assert.equal(directoryHref(DEFAULT_DIRECTORY_QUERY), "/admin/merchants");
  const q = { ...DEFAULT_DIRECTORY_QUERY, q: "a b", status: "active" as const, sort: "volume" as const };
  assert.equal(directoryHref(q), "/admin/merchants?q=a+b&status=active&sort=volume");
  assert.equal(directoryHref(q, { page: 2 }), "/admin/merchants?q=a+b&status=active&sort=volume&page=2");
  assert.equal(directoryHref({ ...q, page: 5 }, { page: 1 }), "/admin/merchants?q=a+b&status=active&sort=volume");
});

test("page count is at least one", () => {
  assert.equal(pageCount(0), 1);
  assert.equal(pageCount(50), 1);
  assert.equal(pageCount(51), 2);
  assert.equal(pageCount(101, 50), 3);
});

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------

test("invoice filters only accept the account's own stores and known networks", () => {
  const stores = ["mrc_a", "mrc_b"];
  assert.deepEqual(parseInvoiceFilters({ inv_status: "paid", inv_store: "mrc_b", inv_network: "tron" }, stores), {
    status: "paid",
    storeId: "mrc_b",
    network: "tron",
  });
  assert.deepEqual(parseInvoiceFilters({ inv_status: "refunded", inv_store: "mrc_other", inv_network: "eth" }, stores), {
    status: "",
    storeId: "",
    network: "",
  });
  assert.equal(parseInvoiceFilters({ inv_network: "none" }, stores).network, "none");
});

test("the invoice list query narrows to one store and uses the current time", () => {
  const now = "2026-11-30T12:00:00.000Z";
  const one = buildInvoiceListQueries(["mrc_a", "mrc_b"], { status: "pending", storeId: "mrc_b", network: "base" }, now, 100);
  assert.deepEqual(one.list.params, [["mrc_b"], now, "base", 100]);
  assert.deepEqual(one.count.params, [["mrc_b"], now, "base"]);
  assert.match(one.list.sql, /i\.status = 'pending' AND i\.expires_at > \$2/);
  assert.match(one.list.sql, /i\.network = \$3/);
  // A store that is not the account's is ignored.
  const all = buildInvoiceListQueries(["mrc_a"], { status: "", storeId: "mrc_x", network: "none" }, now);
  assert.deepEqual(all.list.params[0], ["mrc_a"]);
  assert.match(all.list.sql, /i\.network IS NULL/);
  // Paid needs no time; the limit is capped.
  const paid = buildInvoiceListQueries(["mrc_a"], { status: "paid", storeId: "", network: "" }, now, 50_000);
  assert.deepEqual(paid.list.params, [["mrc_a"], 1000]);
  // No secret column is listed.
  assert.doesNotMatch(paid.list.sql, /signature|api_key|secret/);
});

test("an invoice's real state does not wait for the expiry job", () => {
  const now = "2026-11-30T12:00:00.000Z";
  const past = "2026-11-30T11:00:00.000Z";
  const future = "2026-11-30T13:00:00.000Z";
  assert.deepEqual(effectiveInvoiceStatus({ status: "pending", expires_at: past }, now), { status: "expired", overdue: true });
  assert.deepEqual(effectiveInvoiceStatus({ status: "pending", expires_at: future }, now), { status: "pending", overdue: false });
  // A verified payment waiting for confirmations never expires.
  assert.deepEqual(
    effectiveInvoiceStatus({ status: "confirming", expires_at: past, tx_verified_at: past }, now),
    { status: "confirming", overdue: false }
  );
  assert.deepEqual(effectiveInvoiceStatus({ status: "confirming", expires_at: past, tx_verified_at: null }, now), {
    status: "expired",
    overdue: true,
  });
  assert.deepEqual(effectiveInvoiceStatus({ status: "paid", expires_at: past }, now), { status: "paid", overdue: false });
  const state = invoiceStateSql("i", "$9");
  assert.match(state.open, /tx_verified_at IS NOT NULL/);
  assert.match(state.expired, /i\.status = 'expired'/);
});

test("conversion is paid over paid plus expired", () => {
  assert.equal(conversionRate(0, 0), null);
  assert.equal(conversionRate(3, 1), 0.75);
  assert.equal(conversionRate(5, 0), 1);
  assert.equal(conversionRate(0, 4), 0);
  assert.equal(conversionRate(Number.NaN, 2), 0);
  assert.equal(conversionRate(-1, 1), 0);
});

// ---------------------------------------------------------------------------
// Fee ledger
// ---------------------------------------------------------------------------

test("the running balance follows the recorded order without float drift", () => {
  const rows = [
    { id: "b", amount_usd: "0.2", created_at: "2026-01-02T00:00:00.000Z" },
    { id: "a", amount_usd: 0.1, created_at: "2026-01-02T00:00:00.000Z" },
    { id: "c", amount_usd: "-0.3", created_at: "2026-01-03T00:00:00.000Z" },
    { id: "z", amount_usd: 5.123456, created_at: "2026-01-01T00:00:00.000Z" },
  ];
  const out = withRunningBalance(rows);
  assert.deepEqual(
    out.map((r) => [r.id, r.balance_after_usd]),
    [
      ["z", 5.123456],
      ["a", 5.223456],
      ["b", 5.423456],
      ["c", 5.123456],
    ]
  );
  // The input is not reordered in place.
  assert.equal(rows[0].id, "b");
});

test("showing only the latest entries keeps the balance exact", () => {
  const all = [
    { id: "1", amount_usd: 0.25, created_at: "2026-01-01T00:00:00.000Z" },
    { id: "2", amount_usd: 0.5, created_at: "2026-01-02T00:00:00.000Z" },
    { id: "3", amount_usd: 5.123456, created_at: "2026-01-03T00:00:00.000Z" },
    { id: "4", amount_usd: -0.75, created_at: "2026-01-04T00:00:00.000Z" },
  ];
  const total = "5.123456";
  const latest = all.slice(2);
  const opening = openingBalanceBefore(total, latest);
  assert.equal(opening, 0.75);
  const shown = withRunningBalance(latest, opening);
  assert.equal(shown[shown.length - 1].balance_after_usd, 5.123456);
  assert.deepEqual(
    shown.map((r) => r.balance_after_usd),
    withRunningBalance(all).slice(2).map((r) => r.balance_after_usd)
  );
});

// ---------------------------------------------------------------------------
// Sign-ins
// ---------------------------------------------------------------------------

test("sign-in events are classified, other events are ignored", () => {
  for (const type of LOGIN_SUCCESS_EVENTS) assert.equal(classifyLoginEvent(type), "success");
  for (const type of LOGIN_FAILURE_EVENTS) assert.equal(classifyLoginEvent(type), "failure");
  assert.equal(classifyLoginEvent("LOGIN_FAILED_SOMETHING_NEW"), "failure");
  assert.equal(classifyLoginEvent("LOGIN_2FA_CHALLENGE_ISSUED"), null);
  assert.equal(classifyLoginEvent("MERCHANT_API_KEY_ROTATED"), null);
  assert.equal(classifyLoginEvent(null), null);
});

test("the IP summary groups sign-ins per address, newest first", () => {
  const rows = [
    { ip_address: "203.0.113.5", event_type: "LOGIN_SUCCESS", created_at: "2026-11-01T10:00:00.000Z", user_agent: "Old" },
    { ip_address: "203.0.113.5 ", event_type: "LOGIN_2FA_VERIFIED", created_at: "2026-11-20T10:00:00.000Z", user_agent: "New" },
    { ip_address: "198.51.100.7", event_type: "LOGIN_FAILED_BAD_CREDENTIALS", created_at: "2026-11-25T10:00:00.000Z" },
    { ip_address: "198.51.100.7", event_type: "LOGIN_2FA_FAILED", created_at: "2026-11-24T10:00:00.000Z" },
    { ip_address: "", event_type: "LOGIN_SUCCESS", created_at: "2026-10-01T10:00:00.000Z" },
    { ip_address: "192.0.2.9", event_type: "USER_DASHBOARD_MODE_SWITCHED", created_at: "2026-11-29T10:00:00.000Z" },
  ];
  const summary = summarizeLoginIps(rows);
  assert.deepEqual(
    summary.map((s) => [s.ip, s.signIns, s.failures, s.total, s.firstSeen.slice(0, 10), s.lastSeen.slice(0, 10)]),
    [
      ["198.51.100.7", 0, 2, 2, "2026-11-24", "2026-11-25"],
      ["203.0.113.5", 2, 0, 2, "2026-11-01", "2026-11-20"],
      ["unknown", 1, 0, 1, "2026-10-01", "2026-10-01"],
    ]
  );
  assert.equal(summary[1].lastUserAgent, "New");
  assert.equal(latestSignIn(rows)?.created_at, "2026-11-20T10:00:00.000Z");
  assert.equal(countFailedLoginsSince(rows, "2026-11-25T00:00:00.000Z"), 1);
  assert.equal(countFailedLoginsSince(rows, "2026-01-01T00:00:00.000Z"), 2);
  assert.equal(latestSignIn([]), null);
});

// ---------------------------------------------------------------------------
// Admin history
// ---------------------------------------------------------------------------

test("audit targets match only the forms the code writes: '<label> (<id>)' or the bare id", () => {
  const user = "usr_0123456789abcdef0123";
  const store = "mrc_aaaabbbbccccddddeeee";
  assert.equal(auditTargetMentions(merchantAuditTarget("shop", user), [user]), true);
  assert.equal(auditTargetMentions(storeAuditTarget("Main store", store), [user, store]), true);
  // The older fees route wrote the email in front of the id.
  assert.equal(auditTargetMentions(`jane@example.com (${user})`, [user]), true);
  // Bare ids (affiliate routes).
  assert.equal(auditTargetMentions(user, [user]), true);
  // Anything else is not this account's row.
  assert.equal(auditTargetMentions(`${user}X`, [user]), false);
  assert.equal(auditTargetMentions(`x${user}`, [user]), false);
  assert.equal(auditTargetMentions(`${user}_old`, [user]), false);
  assert.equal(auditTargetMentions(`shop (x${user})`, [user]), false);
  assert.equal(auditTargetMentions(`shop (${user}) note`, [user]), false);
  assert.equal(auditTargetMentions(`${user}9 and ${user} elsewhere`, [user]), false);
  assert.equal(auditTargetMentions("inv_123", [user, store]), false);
  // Ids too short to be real never match.
  assert.equal(auditTargetMentions("usr (abc)", ["abc", ""]), false);
  assert.equal(auditTargetMentions("()", [""]), false);
  assert.equal(auditTargetMentions(null, [user]), false);
});

test("a username or store name shaped like another account's id never pins rows on that account", () => {
  const victim = "usr_0a1b2c3d4e5f60718293";
  const victimStore = "mrc_0a1b2c3d4e5f60718293";
  const attacker = "usr_ffffffffffffffffffff";
  const attackerStore = "mrc_ffffffffffffffffffff";
  // Registration accepts a username equal to another account's id, and store names are free text.
  const attackerAccountRow = merchantAuditTarget(victim, attacker);
  const attackerStoreRows = [
    storeAuditTarget(victimStore, attackerStore),
    storeAuditTarget(`Shop (${victimStore})`, attackerStore),
    storeAuditTarget(`(${victim})`, attackerStore),
  ];
  // Every row about the attacker stays the attacker's.
  assert.equal(auditTargetMentions(attackerAccountRow, [attacker]), true);
  for (const row of attackerStoreRows) assert.equal(auditTargetMentions(row, [attacker, attackerStore]), true);
  // None of them shows on the victim's page, in admin history or internal notes.
  assert.equal(auditTargetMentions(attackerAccountRow, [victim, victimStore]), false);
  for (const row of attackerStoreRows) assert.equal(auditTargetMentions(row, [victim, victimStore]), false);
});

test("the admin history and notes statements match the same target forms, never a substring", () => {
  for (const [name, sql] of [
    ["adminHistory", DETAIL_SQL.adminHistory],
    ["notes", DETAIL_SQL.notes],
  ] as const) {
    assert.doesNotMatch(sql, /strpos|position\(|LIKE/i, `${name} must not search the target for the id`);
    assert.match(sql, /right\(\s*(?:a\.)?target,\s*length\(/, `${name} compares the end of the target`);
    assert.match(sql, /'\(' \|\| /, `${name} anchors the id on its opening parenthesis`);
    assert.match(sql, /(?:a\.)?target = (?:t\.id|\$1::text)/, `${name} accepts a bare id`);
    assert.match(sql, /length\((?:t\.id|\$1::text)\) >= 4/, `${name} ignores ids too short to be real`);
  }
  assert.match(DETAIL_SQL.notes, /action = 'ADMIN_MERCHANT_NOTE'/);
});

test("audit targets keep the id inside the 180-character column", () => {
  const id = "usr_0123456789abcdef0123";
  const target = merchantAuditTarget("u".repeat(400), id);
  assert.ok(target.length <= 180);
  assert.ok(target.endsWith(`(${id})`));
  assert.equal(merchantAuditTarget("shop", id), `shop (${id})`);
});

test("note text is read from its audit row", () => {
  assert.equal(noteFromDetailsJson('{"note":"called them"}'), "called them");
  assert.equal(noteFromDetailsJson('{"other":1}'), "");
  assert.equal(noteFromDetailsJson("{broken"), "");
  assert.equal(noteFromDetailsJson(null), "");
});

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function parse(body: unknown): MerchantActionInput {
  const result = MerchantActionSchema.safeParse(body);
  assert.ok(result.success, JSON.stringify(body));
  return result.data;
}

test("action payloads are validated and trimmed", () => {
  assert.deepEqual(parse({ action: "set_status", status: "banned", reason: "  fraud report  " }), {
    action: "set_status",
    status: "banned",
    reason: "fraud report",
  });
  assert.deepEqual(parse({ action: "add_note", note: " hello there " }), { action: "add_note", note: "hello there" });
  // Step-up fields in the body are allowed and dropped.
  assert.deepEqual(parse({ action: "reveal_email", master_pin: "123456" }), { action: "reveal_email" });

  const refused: Array<[unknown, string]> = [
    [{ action: "set_status", status: "banned" }, "Give a reason (at least 3 characters)."],
    [{ action: "set_status", status: "banned", reason: "  x " }, "Give a reason (at least 3 characters)."],
    [{ action: "set_status", status: "suspended", reason: "abc" }, ""],
    [{ action: "rotate_api_key", store_id: "../etc", reason: "abc" }, "Unknown store."],
    [{ action: "adjust_fee_balance", amount_usd: 200000, note: "big" }, "The amount must be between -$100,000 and $100,000."],
    [{ action: "adjust_fee_balance", amount_usd: "5", note: "text" }, "Give the amount in US dollars."],
    [{ action: "add_note", note: "x".repeat(2001) }, "Keep the note under 2,000 characters."],
    [{ action: "delete_everything" }, "Unknown action."],
    [{}, "Unknown action."],
  ];
  for (const [body, message] of refused) {
    const result = MerchantActionSchema.safeParse(body);
    assert.equal(result.success, false, JSON.stringify(body));
    if (!result.success && message) assert.equal(describeActionError(result.error.issues), message, JSON.stringify(body));
  }
});

test("every action but a note needs step-up and has an audit name", () => {
  for (const action of MERCHANT_ACTIONS) {
    assert.equal(actionNeedsStepUp(action), action !== "add_note", action);
    assert.match(MERCHANT_ACTION_AUDIT[action], /^[A-Z][A-Z0-9_]+$/);
  }
  assert.equal(MERCHANT_ACTION_AUDIT.add_note, "ADMIN_MERCHANT_NOTE");
  assert.equal(MERCHANT_ACTION_AUDIT.reveal_email, "ADMIN_REVEAL_MERCHANT_EMAIL");
});

test("a super admin is never banned and nobody changes their own status", () => {
  const admin = { id: "usr_admin", role: "super_admin", status: "active", two_fa_enabled: 1 };
  const merchant = { id: "usr_merchant", role: "merchant", status: "active", two_fa_enabled: 1 };
  assert.deepEqual(checkStatusChange({ actorUserId: "usr_admin", target: merchant, nextStatus: "banned" }), null);
  assert.equal(checkStatusChange({ actorUserId: "usr_other", target: admin, nextStatus: "banned" })?.status, 403);
  assert.equal(checkStatusChange({ actorUserId: "usr_admin", target: admin, nextStatus: "active" })?.status, 403);
  // Lifting a ban from another super admin is allowed.
  assert.equal(
    checkStatusChange({ actorUserId: "usr_other", target: { ...admin, status: "banned" }, nextStatus: "active" }),
    null
  );
});

test("2FA reset is refused for super admins, yourself and accounts without 2FA", () => {
  const reset = parse({ action: "reset_2fa", reason: "lost phone" });
  const merchant = { id: "usr_m", role: "merchant", status: "active", two_fa_enabled: 1 };
  assert.equal(checkMerchantActionAllowed(reset, "usr_admin", merchant), null);
  assert.equal(checkMerchantActionAllowed(reset, "usr_admin", { ...merchant, two_fa_enabled: "1" }), null);
  assert.equal(checkMerchantActionAllowed(reset, "usr_m", merchant)?.status, 403);
  assert.equal(checkMerchantActionAllowed(reset, "usr_admin", { ...merchant, role: "super_admin" })?.status, 403);
  assert.deepEqual(checkMerchantActionAllowed(reset, "usr_admin", { ...merchant, two_fa_enabled: 0 }), {
    message: "2FA is already off for this account.",
    status: 409,
  });
  // Other actions have no account rule here.
  assert.equal(checkMerchantActionAllowed(parse({ action: "add_note", note: "abc" }), "usr_m", merchant), null);
});

test("timeline text tells the merchant what happened without internal details", () => {
  for (const event of Object.keys(MERCHANT_TIMELINE_EVENTS) as Array<keyof typeof MERCHANT_TIMELINE_EVENTS>) {
    const text = merchantTimelineDetails(event, { storeName: "Shop", storeId: "mrc_1", allowed: true, amountUsd: -2.5 });
    assert.ok(text.length > 20 && text.length <= 1000, event);
    assert.match(text, /Payvify support/, event);
    assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(text), "no emoji");
  }
  assert.equal(
    merchantTimelineDetails("feeAdjusted", { amountUsd: -2.5 }),
    "Fee balance adjusted by -$2.50 by Payvify support."
  );
  assert.match(merchantTimelineDetails("apiKeyRotated", { storeName: "Shop", storeId: "mrc_1" }), /store "Shop" \(mrc_1\)/);
});

// ---------------------------------------------------------------------------
// Fee balance limit (per account and platform default)
// ---------------------------------------------------------------------------

test("set_fee_balance_limit takes $1 to $100,000 in cents, or null for the platform default, with a reason", () => {
  assert.equal(FEE_BALANCE_LIMIT_MIN_USD, 1);
  assert.equal(FEE_BALANCE_LIMIT_MAX_USD, 100000);
  assert.deepEqual(parse({ action: "set_fee_balance_limit", limit_usd: 25, reason: " trusted, high volume " }), {
    action: "set_fee_balance_limit",
    limit_usd: 25,
    reason: "trusted, high volume",
  });
  assert.deepEqual(parse({ action: "set_fee_balance_limit", limit_usd: null, reason: "back to normal" }), {
    action: "set_fee_balance_limit",
    limit_usd: null,
    reason: "back to normal",
  });
  for (const ok of [1, 12.5, 12.34, 0.1 + 0.2 + 9.7, 100000]) {
    assert.equal(
      MerchantActionSchema.safeParse({ action: "set_fee_balance_limit", limit_usd: ok, reason: "abc" }).success,
      true,
      String(ok)
    );
  }
  const refused: Array<[unknown, string]> = [
    [{ action: "set_fee_balance_limit", limit_usd: 0.99, reason: "abc" }, "The limit must be between $1 and $100,000."],
    [{ action: "set_fee_balance_limit", limit_usd: 0, reason: "abc" }, "The limit must be between $1 and $100,000."],
    [{ action: "set_fee_balance_limit", limit_usd: -5, reason: "abc" }, "The limit must be between $1 and $100,000."],
    [{ action: "set_fee_balance_limit", limit_usd: 100000.01, reason: "abc" }, "The limit must be between $1 and $100,000."],
    [{ action: "set_fee_balance_limit", limit_usd: 12.345, reason: "abc" }, "Give the limit in dollars and cents, with at most 2 decimals."],
    [{ action: "set_fee_balance_limit", limit_usd: "25", reason: "abc" }, "Give the limit in US dollars."],
    [{ action: "set_fee_balance_limit", reason: "abc" }, "Give the limit in US dollars."],
    [{ action: "set_fee_balance_limit", limit_usd: Number.POSITIVE_INFINITY, reason: "abc" }, ""],
    [{ action: "set_fee_balance_limit", limit_usd: 25 }, "Give a reason (at least 3 characters)."],
    [{ action: "set_fee_balance_limit", limit_usd: 25, reason: " x " }, "Give a reason (at least 3 characters)."],
  ];
  for (const [body, message] of refused) {
    const result = MerchantActionSchema.safeParse(body);
    assert.equal(result.success, false, JSON.stringify(body));
    if (!result.success && message) assert.equal(describeActionError(result.error.issues), message, JSON.stringify(body));
  }
  // The same rule for the platform default (PUT /api/admin/settings).
  assert.equal(FeeBalanceLimitUsdSchema.safeParse(5).success, true);
  assert.equal(FeeBalanceLimitUsdSchema.safeParse(null).success, false, "the platform default cannot be cleared");
  assert.equal(FeeBalanceLimitUsdSchema.safeParse(7.005).success, false);
});

test("changing an account's limit needs step-up, is audited and is shown on the merchant's own timeline", () => {
  assert.ok(MERCHANT_ACTIONS.includes("set_fee_balance_limit"));
  assert.equal(actionNeedsStepUp("set_fee_balance_limit"), true);
  assert.equal(MERCHANT_ACTION_AUDIT.set_fee_balance_limit, "ADMIN_FEE_BALANCE_LIMIT_CHANGED");
  assert.equal(MERCHANT_TIMELINE_EVENTS.feeLimitChanged, "ADMIN_FEE_BALANCE_LIMIT_CHANGED");
  // Any account may get a limit, including the operator's own.
  const merchant = { id: "usr_m", role: "merchant", status: "active", two_fa_enabled: 0 };
  const body = parse({ action: "set_fee_balance_limit", limit_usd: 40, reason: "agreed by email" });
  assert.equal(checkMerchantActionAllowed(body, "usr_admin", merchant), null);
  assert.equal(checkMerchantActionAllowed(body, "usr_m", { ...merchant, role: "super_admin" }), null);

  const custom = merchantTimelineDetails("feeLimitChanged", { limitUsd: 40 });
  assert.equal(
    custom,
    "Fee balance limit set to $40.00 for this account by Payvify support. Payment methods whose fee goes on the balance pause when it reaches this amount, until it is paid."
  );
  const back = merchantTimelineDetails("feeLimitChanged", { limitUsd: null });
  assert.match(back, /^Fee balance limit set back to the platform default by Payvify support\./);
  // Never the operator, never the reason.
  for (const text of [custom, back]) {
    assert.doesNotMatch(text, /agreed|admin|reason/i);
  }
});

test("the audit row of a limit change records both stored values, what they meant and the reason", () => {
  assert.deepEqual(feeLimitAuditDetails({ before: null, after: 25, platformDefaultUsd: 5, reason: "VIP" }), {
    from: null,
    to: 25,
    from_kind: "platform_default",
    to_kind: "custom",
    effective_before_usd: 5,
    effective_after_usd: 25,
    platform_default_usd: 5,
    reason: "VIP",
  });
  assert.deepEqual(feeLimitAuditDetails({ before: 25, after: null, platformDefaultUsd: 7.5 }), {
    from: 25,
    to: null,
    from_kind: "custom",
    to_kind: "platform_default",
    effective_before_usd: 25,
    effective_after_usd: 7.5,
    platform_default_usd: 7.5,
    reason: undefined,
  });
  // The default could not be read: nothing is made up.
  const unknown = feeLimitAuditDetails({ before: null, after: 10, platformDefaultUsd: null, reason: "x" });
  assert.equal(unknown.effective_before_usd, null);
  assert.equal(unknown.platform_default_usd, null);
  assert.equal(unknown.effective_after_usd, 10);
  // logAdminAudit drops keys that look secret: none of these may.
  for (const key of Object.keys(unknown)) {
    assert.doesNotMatch(key, /password|secret|pin|otp|private|encrypted|token|api_key|recovery|totp|database_url|jwt|cipher/i, key);
  }
});

test("stored limits and cents", () => {
  assert.equal(storedFeeLimitUsd(null), null);
  assert.equal(storedFeeLimitUsd(undefined), null);
  assert.equal(storedFeeLimitUsd(""), null);
  assert.equal(storedFeeLimitUsd("  "), null);
  assert.equal(storedFeeLimitUsd("25.00"), 25);
  assert.equal(storedFeeLimitUsd("12.50"), 12.5);
  assert.equal(storedFeeLimitUsd(7), 7);
  assert.equal(storedFeeLimitUsd("abc"), null);
  assert.equal(storedFeeLimitUsd(true), null);
  // A value outside the range is recorded as the gate applied it, not as the platform default.
  assert.equal(storedFeeLimitUsd("0"), 1);
  assert.equal(storedFeeLimitUsd("0.00"), 1);
  assert.equal(storedFeeLimitUsd("500000.00"), 100000);
  assert.equal(roundLimitUsd(12.345), 12.35);
  assert.equal(roundLimitUsd(10.1), 10.1);
  assert.equal(hasWholeCents(10.1), true);
  assert.equal(hasWholeCents(0.1 + 0.2), true, "float noise is not a third decimal");
  assert.equal(hasWholeCents(12.345), false);
  assert.equal(hasWholeCents(Number.NaN), false);
  assert.equal(hasWholeCents(Number.POSITIVE_INFINITY), false);
});

test("saving the platform default: only a real change (or a repair) is written and needs step-up", () => {
  // Not sent: nothing happens.
  assert.deepEqual(planPlatformFeeLimitSave({ sentUsd: undefined, effectiveBeforeUsd: 5, savedRaw: "" }), {
    changed: false,
    nextUsd: 5,
    replacedSavedValue: null,
  });
  // The same amount as in force, never saved or saved in another notation: no change.
  assert.equal(planPlatformFeeLimitSave({ sentUsd: 5, effectiveBeforeUsd: 5, savedRaw: "" }).changed, false);
  assert.equal(planPlatformFeeLimitSave({ sentUsd: 5, effectiveBeforeUsd: 5, savedRaw: "5.00" }).changed, false);
  assert.equal(planPlatformFeeLimitSave({ sentUsd: 25, effectiveBeforeUsd: 25, savedRaw: " 25 " }).changed, false);
  // A new amount.
  assert.deepEqual(planPlatformFeeLimitSave({ sentUsd: 20, effectiveBeforeUsd: 5, savedRaw: "" }), {
    changed: true,
    nextUsd: 20,
    replacedSavedValue: null,
  });
  // An unusable saved value is replaced even by the amount the runtime already falls back to, and kept on record.
  assert.deepEqual(planPlatformFeeLimitSave({ sentUsd: 5, effectiveBeforeUsd: 5, savedRaw: "five" }), {
    changed: true,
    nextUsd: 5,
    replacedSavedValue: "five",
  });
  assert.equal(planPlatformFeeLimitSave({ sentUsd: 1, effectiveBeforeUsd: 1, savedRaw: "0.5" }).changed, true);
  assert.equal(planPlatformFeeLimitSave({ sentUsd: 9, effectiveBeforeUsd: 5, savedRaw: "x".repeat(99) }).replacedSavedValue?.length, 40);

  // The form is told when the saved value is unusable, so it sends the amount even unchanged.
  assert.equal(feeLimitSettingIsUnusable("five", 5), true);
  assert.equal(feeLimitSettingIsUnusable("0.5", 1), true, "clamped by the runtime: not what was saved");
  assert.equal(feeLimitSettingIsUnusable("12.345", 12.35), true);
  assert.equal(feeLimitSettingIsUnusable("", 5), false, "never saved: the built-in default");
  assert.equal(feeLimitSettingIsUnusable(undefined, 5), false);
  assert.equal(feeLimitSettingIsUnusable(null, 5), false);
  assert.equal(feeLimitSettingIsUnusable("5.00", 5), false);
  assert.equal(feeLimitSettingIsUnusable(" 25 ", 25), false);
  // Whatever it flags, saving the same amount repairs it.
  for (const savedRaw of ["five", "0.5", "12.345", "1e9"]) {
    const effective = savedRaw === "0.5" ? 1 : savedRaw === "12.345" ? 12.35 : savedRaw === "1e9" ? 100000 : 5;
    assert.equal(feeLimitSettingIsUnusable(savedRaw, effective), true, savedRaw);
    assert.equal(planPlatformFeeLimitSave({ sentUsd: effective, effectiveBeforeUsd: effective, savedRaw }).changed, true, savedRaw);
  }
});

test("the limit typed in a form is read like the server reads it", () => {
  assert.deepEqual(parseFeeLimitInput("25"), { ok: true, value: 25 });
  assert.deepEqual(parseFeeLimitInput(" $12.5 "), { ok: true, value: 12.5 });
  assert.deepEqual(parseFeeLimitInput("1"), { ok: true, value: 1 });
  assert.deepEqual(parseFeeLimitInput("100000.00"), { ok: true, value: 100000 });
  for (const bad of ["", "  ", "abc", "12.345", "1,000", "-5", "1e3", "0x10", "0.99", "0", "100000.01", "Infinity"]) {
    const result = parseFeeLimitInput(bad);
    assert.equal(result.ok, false, bad);
    if (!result.ok) assert.ok(result.error.length > 10, bad);
  }
  assert.match((parseFeeLimitInput("0.5") as { error: string }).error, /\$1 to \$100,000/);
  // Every amount the form accepts, the API accepts too.
  for (const text of ["1", "7.5", "12.34", "99999.99", "100000"]) {
    const result = parseFeeLimitInput(text);
    assert.ok(result.ok && FeeBalanceLimitUsdSchema.safeParse(result.value).success, text);
  }
  assert.equal(feeLimitInputText(5), "5");
  assert.equal(feeLimitInputText(12.5), "12.50");
  assert.equal(formatLimitUsd(100000), "$100,000.00");
  assert.equal(formatLimitUsd(Number.NaN), "$0.00");
});

test("the effect of a new limit on the account's rails is described as the gate will apply it", () => {
  // At $5 owed with the $5 default the rails are paused; raising the limit opens them at once.
  assert.match(describeLimitEffect(5, 5, 25), /^The account owes \$5\.00\. At \$25\.00 its .* turn back on at once\.$/);
  // Lowering it below the balance pauses them at once.
  assert.match(describeLimitEffect(7.2, 25, 5), /At \$5\.00 its .* pause at once, until it pays\.$/);
  // Still over the limit.
  assert.match(describeLimitEffect(30, 25, 10), /stay paused until it pays\.$/);
  // Under both.
  assert.match(describeLimitEffect(2, 5, 25), /stay on until the balance reaches \$25\.00\.$/);
  // Rounded to the cent first, as the gate does: 4.996 is $5.00.
  assert.equal(describeFeeBalance(4.996, 5).blocked, true);
  assert.match(describeLimitEffect(4.996, 25, 5), /pause at once/);
  // And as ROUND(numeric, 2) in the admin counts does: a ledger sum of 9.995 is $10.00.
  assert.equal(describeFeeBalance(9.995, 10).blocked, true);
  assert.match(describeLimitEffect(9.995, 25, 10), /^The account owes \$10\.00\. At \$10\.00 its .* pause at once/);
});

// ---------------------------------------------------------------------------
// The profile shows the account's limit and where it comes from
// ---------------------------------------------------------------------------

const stubRouter = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {}, hmrRefresh() {} };

/** Visible text of a server render inside the page's action provider. */
function renderText(element: ReactElement): string {
  const html = renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: stubRouter as never },
      createElement(AdminActionProvider, null, element)
    )
  );
  return html
    .replace(/<!-- -->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ");
}

function profile(kpis: Partial<MerchantDetail["kpis"]>, sectionErrors: string[] = []): MerchantDetail {
  const base = {
    lifetimeVolumeUsd: 0,
    volume30dUsd: 0,
    paid30dCount: 0,
    paidCount: 0,
    expiredCount: 0,
    conversion: null,
    averagePaymentUsd: null,
    openCount: 0,
    openUsd: 0,
    onChainFeesUsd: 0,
    feeAccrualsUsd: 0,
    whiteLabelSurchargesUsd: 0,
    feePaymentsUsd: 0,
    feeAdjustmentsUsd: 0,
    feeBalanceUsd: 7.2,
    feeBalanceRawUsd: 7.2,
    feeBalanceAtLimit: false,
    feeLimitUsd: 25,
    feeLimitSource: "custom" as const,
    feeLimitDefaultUsd: 5,
    feeLimitKnown: true,
    uniquePayers: 0,
    invoiceCount: 0,
    firstInvoiceAt: null,
    lastPaidAt: null,
  };
  return {
    generatedAt: "2026-11-30T12:00:00.000Z",
    account: {
      id: "usr_0a1b2c3d4e5f60718293",
      username: "alice",
      role: "merchant",
      status: "active",
      isVerified: false,
      twoFaEnabled: false,
      defaultPayoutWallet: "",
      dashboardMode: "developer",
      modeOnboarded: true,
      bio: null,
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-01T00:00:00.000Z",
      emailOnFile: false,
      emailMasked: null,
      referralCode: null,
      referredBy: null,
      affiliateRateOverride: null,
      affiliatePayoutChain: "base",
      affiliatePayoutToken: "USDC",
      affiliatePayoutAddress: "",
    },
    lastSignIn: null,
    kpis: { ...base, ...kpis },
    stores: [],
    feeLedger: { totalEntries: 0, entries: [] },
    telegram: { linked: false, chatIdMasked: "", username: null, prefs: {}, pending: null, chat: null },
    sectionErrors,
  } as unknown as MerchantDetail;
}

test("fee ledger section: a custom limit is shown with the platform default and can be removed", () => {
  const text = renderText(createElement(FeeLedgerSection, { detail: profile({}) }));
  assert.match(text, /Fee balance limit Custom for this account Custom for this account: \$25\.00 Platform default: \$5\.00/);
  assert.match(text, /Set a custom limit/);
  assert.match(text, /Use the platform default/);
  assert.match(text, /Limit \$25\.00 \(custom\)/, "the balance card names the limit and its source");
  assert.match(text, /\$1 to \$100,000/);
  // What a change reaches, as the gate checks it: open checkouts without a coin or amount yet too.
  assert.match(
    text,
    /A change applies at once, in both directions, to new invoices, and checkouts already open where the customer has not yet chosen the coin or entered the amount; a checkout whose coin and amount are already set is not affected\./
  );
  assert.equal(text.includes("invoices already created are not affected"), false, "the old, untrue sentence is gone");
  assert.match(text, /pause until it is paid, and so does its white-label branding/);
  assert.match(text, /Direct rails pause while the balance is \$25\.00 or more \(this account's limit\)/);

  // The custom limit field is described by the allowed range before anything is sent.
  const html = renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: stubRouter as never },
      createElement(AdminActionProvider, null, createElement(FeeLedgerSection, { detail: profile({}) }))
    )
  );
  const field = /<input[^>]*placeholder="25"[^>]*>/.exec(html)?.[0] ?? "";
  const describedBy = /aria-describedby="([^"]+)"/.exec(field)?.[1] ?? "";
  assert.ok(describedBy, "the field has a description");
  const rangeHint = new RegExp(`<p id="${describedBy.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*>([\\s\\S]*?)</p>`).exec(html);
  assert.equal(rangeHint?.[1].replace(/<!-- -->/g, ""), "From $1 to $100,000, in dollars and cents.");
  assert.equal(feeLimitHint({ feeLimitUsd: 5, feeLimitSource: "default" }), "Limit $5.00 (platform default)");
  assert.equal(/[\u{1F300}-\u{1FAFF}]/u.test(text), false, "no emoji");
});

test("fee ledger section: the platform default offers only a custom limit; at the limit it says so", () => {
  const text = renderText(
    createElement(FeeLedgerSection, {
      detail: profile({ feeLimitUsd: 5, feeLimitSource: "default", feeBalanceUsd: 5, feeBalanceAtLimit: true }),
    })
  );
  assert.match(text, /Platform default: \$5\.00/);
  assert.match(text, /Set a custom limit/);
  assert.equal(text.includes("Use the platform default"), false);
  assert.match(text, /At the \$5\.00 limit: direct rails paused/);
});

test("fee ledger section: when the account's limit cannot be read, no form starts from a wrong value", () => {
  const text = renderText(createElement(FeeLedgerSection, { detail: profile({ feeLimitSource: "default" }, ["fee-limit"]) }));
  assert.match(text, /This account's own fee balance limit could not be loaded just now/);
  assert.equal(text.includes("Set a custom limit"), false);
  assert.match(text, /Limit not known/);
});

test("a limit that could not be read is shown as not known everywhere, never as the platform default", () => {
  // As loadMerchantDetail returns it: the platform default stands in, flagged as not known.
  const unknown = profile(
    {
      feeBalanceUsd: 40,
      feeBalanceRawUsd: 40,
      feeBalanceAtLimit: false,
      feeLimitUsd: 5,
      feeLimitSource: "default",
      feeLimitKnown: false,
    },
    ["fee-limit"]
  );
  assert.equal(isFeeLimitKnown(unknown), false);
  assert.equal(isFeeLimitKnown(profile({})), true);
  assert.equal(isFeeLimitKnown(profile({}, ["fee-limit"])), false, "the section error alone is enough");
  assert.equal(isFeeLimitKnown(profile({ feeLimitKnown: false })), false, "the flag alone is enough");

  const overview = renderText(createElement(OverviewSection, { detail: unknown }));
  assert.match(overview, /Fee balance now \$40\.00 Limit not known \(this account's own limit could not be read\); paid so far \$0\.00/);
  assert.doesNotMatch(overview, /platform default|direct rails are paused/);

  // Even if a stale "at the limit" reached the page, it is not claimed.
  for (const detail of [unknown, { ...unknown, kpis: { ...unknown.kpis, feeBalanceAtLimit: true } }]) {
    const header = renderText(createElement(MerchantHeader, { detail, isSelf: false }));
    assert.match(header, /Fee limit not known/);
    assert.doesNotMatch(header, /Fee balance at the limit|Custom fee limit/);
    const ledger = renderText(createElement(FeeLedgerSection, { detail }));
    assert.match(ledger, /Balance now \$40\.00 Limit not known/);
    assert.doesNotMatch(ledger, /At the \$5\.00 limit/);
    assert.match(ledger, /Direct rails pause while the balance is at or above this account's limit, which could not be read just now\./);
    assert.doesNotMatch(ledger, /this account's limit\)/, "the adjust form does not name the default as its limit");
  }

  // The stores' payment methods leave the fee balance out, and say so.
  const store = {
    id: "mer_0a1b2c3d",
    name: "Alice shop",
    websiteUrl: null,
    callbackUrl: null,
    apiKeyPrefix: "pvf_live_abcd...",
    defaultSettlementMode: "auto",
    allowDirectSettlement: false,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    paidCount: 0,
    settledUsd: 0,
    invoiceCount: 0,
    lastInvoiceAt: null,
    payoutAddresses: [],
    whiteLabel: null,
    paymentMethods: [],
  };
  const platform = { feePercent: 0.5, minInvoiceUsd: 0.5, maxInvoiceUsd: 1_000_000 };
  const stores = renderText(
    createElement(StoresSection, { detail: { ...unknown, platform, stores: [store] } as unknown as MerchantDetail })
  );
  assert.match(stores, /This account's fee balance limit could not be read, so these statuses leave the fee balance out: rails whose fee goes on the balance may be paused\./);
  const known = renderText(
    createElement(StoresSection, {
      detail: { ...profile({ feeBalanceAtLimit: true }), platform, stores: [store] } as unknown as MerchantDetail,
    })
  );
  assert.match(known, /The fee balance is at its limit, so rails whose fee goes on the balance are paused\./);
  assert.doesNotMatch(known, /could not be read/);
});

test("the profile's KPI card and header name a custom limit", () => {
  const overview = renderText(createElement(OverviewSection, { detail: profile({}) }));
  assert.match(overview, /Fee balance now \$7\.20 Limit \$25\.00 \(custom for this account\); paid so far \$0\.00/);
  const atDefault = renderText(
    createElement(OverviewSection, {
      detail: profile({ feeLimitUsd: 5, feeLimitSource: "default", feeBalanceUsd: 5, feeBalanceAtLimit: true }),
    })
  );
  assert.match(atDefault, /At its \$5\.00 limit \(platform default\): direct rails are paused/);
  const header = renderText(createElement(MerchantHeader, { detail: profile({}), isSelf: false }));
  assert.match(header, /Custom fee limit \$25\.00/);
  const plain = renderText(createElement(MerchantHeader, { detail: profile({ feeLimitSource: "default", feeLimitUsd: 5 }), isSelf: false }));
  assert.equal(plain.includes("Custom fee limit"), false);
});

test("the export and the detail statements: the account's own limit is read on its own", () => {
  assert.equal(DETAIL_SQL.feeLimit, "SELECT fee_balance_limit_usd::text AS fee_balance_limit_usd FROM users WHERE id = $1");
  assert.doesNotMatch(DETAIL_SQL.account, /fee_balance_limit_usd/, "a missing column must not hide the whole account");
});

// ---------------------------------------------------------------------------
// Addresses, display helpers and the statements themselves
// ---------------------------------------------------------------------------

test("payout addresses are checked per network with an explorer link and AML key", () => {
  const evm = checkPayoutAddress("base", " 0xAbCdEf0123456789abcdef0123456789ABCDEF01 ");
  assert.equal(evm.state, "valid");
  assert.equal(evm.amlKey, "0xabcdef0123456789abcdef0123456789abcdef01");
  assert.equal(evm.explorerUrl, "https://basescan.org/address/0xAbCdEf0123456789abcdef0123456789ABCDEF01");
  const wrongChain = checkPayoutAddress("solana", "0xAbCdEf0123456789abcdef0123456789ABCDEF01");
  assert.equal(wrongChain.state, "invalid");
  assert.equal(wrongChain.explorerUrl, null);
  assert.deepEqual(checkPayoutAddress("tron", ""), { address: "", state: "missing", explorerUrl: null, amlKey: "" });
  assert.equal(PAYOUT_ADDRESS_FIELDS.length, 10);
  assert.equal(new Set(PAYOUT_ADDRESS_FIELDS.map((f) => f.field)).size, 10);
});

test("display helpers", () => {
  assert.equal(maskEmail("jane.doe@example.com"), "j***@example.com");
  assert.equal(maskEmail("@example.com"), "hidden");
  assert.equal(maskEmail("no-at-sign"), "hidden");
  assert.equal(maskEmail(""), null);
  assert.equal(webhookEventName('{"event":"invoice.paid"}'), "invoice.paid");
  assert.equal(webhookEventName("not json"), null);
  assert.equal(webhookEventName('{"event":5}'), null);
  assert.equal(formatUsd(1234.5), "$1,234.50");
  assert.equal(formatUsd(-2.5), "-$2.50");
  assert.equal(formatUsd(-0.004), "$0.00");
  assert.equal(formatUsd("oops"), "$0.00");
  assert.equal(formatUsd(5.123456, 4), "$5.1235");
  assert.equal(formatPercent(0.756), "75.6%");
  assert.equal(formatPercent(null), "n/a");
  assert.equal(formatUtc("2026-11-30T14:05:59.000Z"), "2026-11-30 14:05 UTC");
  assert.equal(formatUtc("2026-11-30T14:05:59.000Z", { dateOnly: true }), "2026-11-30");
  assert.equal(formatUtc("garbage"), "");
  assert.equal(formatUtc(null), "");
  assert.equal(shortenMiddle("0x1234567890abcdef1234567890abcdef12345678", 6, 4), "0x1234...5678");
  assert.equal(shortenMiddle("short"), "short");
});

test("the detail statements never select a secret", () => {
  const secret = /password_hash|personal_key|api_key_hash|api_key_encrypted|webhook_secret|\bsignature\b|visitor_hash|ip_hash|code_hash|token_hash|totp_/;
  for (const [name, sql] of Object.entries(DETAIL_SQL)) {
    assert.doesNotMatch(sql, secret, name);
    assert.match(sql, /^\s*SELECT\b/, `${name} is a SELECT`);
    assert.doesNotMatch(sql, /SELECT \*/, `${name} lists its columns`);
    if (name !== "account") assert.doesNotMatch(sql, /email_encrypted/, name);
  }
  const built = buildMerchantDirectoryQueries(DEFAULT_DIRECTORY_QUERY);
  assert.doesNotMatch(built.list.sql, secret);
  assert.doesNotMatch(built.list.sql, /email_encrypted/);
});
