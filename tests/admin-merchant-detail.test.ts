import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_DIRECTORY_QUERY,
  DETAIL_SQL,
  DIRECTORY_KPI_SQL,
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
  effectiveInvoiceStatus,
  escapeLikePattern,
  formatPercent,
  formatUsd,
  formatUtc,
  invoiceStateSql,
  latestSignIn,
  maskEmail,
  merchantAuditTarget,
  merchantTimelineDetails,
  noteFromDetailsJson,
  openingBalanceBefore,
  pageCount,
  parseInvoiceFilters,
  parseMerchantDirectoryQuery,
  shortenMiddle,
  storeAuditTarget,
  summarizeLoginIps,
  webhookEventName,
  withRunningBalance,
  type MerchantActionInput,
} from "../src/lib/admin-merchant-detail";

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
  assert.match(DIRECTORY_KPI_SQL, /HAVING ROUND\(SUM\(amount_usd\), 2\) >= \$1/);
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
