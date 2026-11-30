import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActivityTable, SignInTable } from "../src/components/dashboard/security/SecurityLogTables";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  checkNewPassword,
  passwordChecklist,
  passwordLength,
} from "../src/app/api/merchant/account/password-policy";
import { AccountActionSchema } from "../src/app/api/merchant/account/account-schema";
import { accountSecurityNoticeLines } from "../src/app/api/merchant/account/security-notice";
import {
  ACCOUNT_ACTIVITY_EVENTS,
  ACCOUNT_ACTIVITY_EVENT_TYPES,
  SUPPORT_ACTIVITY_EVENTS,
  SUPPORT_IP_LABEL,
  classifyOperatingSystem,
  describeActivityEvent,
  describeIpAddress,
  describeLoginEvent,
  describeUserAgent,
  ipAddressNote,
  isSupportActivity,
  maskEmail,
} from "../src/components/dashboard/security/security-events";
import {
  activityCountStatement,
  activityPageStatement,
  lastSignInStatement,
  signInCountStatement,
  signInPageStatement,
} from "../src/app/dashboard/security/security-data";
import {
  ADMIN_CONSOLE_IP_LABEL,
  MERCHANT_TIMELINE_EVENTS,
  merchantTimelineDetails,
} from "../src/lib/admin-merchant-detail";

const rules = (password: string, username = "merchantjoe", currentPassword?: string) =>
  checkNewPassword({ password, username, currentPassword }).problems.map((p) => p.rule);

test("password policy: 12 characters minimum, 128 maximum", () => {
  assert.equal(PASSWORD_MIN_LENGTH, 12);
  assert.equal(PASSWORD_MAX_LENGTH, 128);
  assert.deepEqual(rules("Tr0ub4dor&3"), ["min_length"]); // 11 characters
  assert.deepEqual(rules("Tr0ub4dor&3x"), []); // 12 characters
  assert.equal(checkNewPassword({ password: "Tr0ub4dor&3x", username: "merchantjoe" }).ok, true);
  assert.deepEqual(rules(`k9$${"x7Lq".repeat(31)}`), []); // 127
  assert.deepEqual(rules(`k9$${"x7Lq".repeat(31)}A`), []); // 128
  assert.deepEqual(rules(`k9$${"x7Lq".repeat(31)}AB`), ["max_length"]); // 129
  assert.deepEqual(rules(""), ["min_length"]);
});

test("password policy: length counts characters, not UTF-16 units", () => {
  const astral = "\u{1D400}"; // MATHEMATICAL BOLD CAPITAL A: two UTF-16 units, one character
  assert.equal(passwordLength(astral), 1);
  assert.equal(astral.length, 2);
  // 6 astral characters are 12 UTF-16 units but only 6 characters.
  assert.deepEqual(rules(`${astral}b${astral}c${astral}d${astral}e${astral}f${astral}g`), []);
  assert.deepEqual(rules(astral.repeat(3) + "qZ8!wR"), ["min_length"]);
});

test("password policy: refuses spaces at the start or end (sign-in does not trim)", () => {
  assert.deepEqual(rules(" Tr0ub4dor&3xy"), ["edge_spaces"]);
  assert.deepEqual(rules("Tr0ub4dor&3xy "), ["edge_spaces"]);
  assert.deepEqual(rules("Tr0ub4 dor&3xy"), []); // spaces inside are fine
});

test("password policy: must not contain the username, in any case", () => {
  assert.deepEqual(rules("merchantjoe2026!"), ["contains_username"]);
  assert.deepEqual(rules("2026-MerchantJoe!"), ["contains_username"]);
  assert.deepEqual(rules("MERCHANTJOE-pass", " MerchantJoe "), ["contains_username"]);
  // Usernames shorter than 3 characters (none can register) are not checked.
  assert.deepEqual(rules("ab-correct-horse", "ab"), []);
});

test("password policy: the new password must differ from the current one", () => {
  assert.deepEqual(rules("Correct-Horse-9", "merchantjoe", "Correct-Horse-9"), ["same_as_current"]);
  assert.deepEqual(rules("Correct-Horse-9", "merchantjoe", "correct-horse-9"), []);
  assert.deepEqual(rules("Correct-Horse-9", "merchantjoe", ""), []);
});

test("password policy: repeated characters, sequences and common passwords are refused", () => {
  assert.deepEqual(rules("aaaaaaaaaaaaaaa"), ["repeated_character"]);
  assert.deepEqual(rules("############"), ["repeated_character"]);
  assert.deepEqual(rules("Password1234"), ["too_common"]);
  assert.deepEqual(rules("QWERTY123456"), ["too_common"]);
  assert.deepEqual(rules("abcdefghijklm"), ["too_common"]);
  assert.deepEqual(rules("zyxwvutsrqpo"), ["too_common"]);
  assert.deepEqual(rules("4567890123456"), ["too_common"]); // digits wrap 9 -> 0
  assert.deepEqual(rules("9876543210987"), ["too_common"]);
  assert.deepEqual(rules("abcdefghijkz"), []);
});

test("password policy: every problem is reported, with a sentence for each", () => {
  const result = checkNewPassword({ password: " joe", username: "joe", currentPassword: " joe" });
  assert.equal(result.ok, false);
  assert.deepEqual(
    result.problems.map((p) => p.rule),
    ["min_length", "edge_spaces", "contains_username", "same_as_current"]
  );
  for (const problem of result.problems) {
    assert.match(problem.message, /^[A-Z].*\.$/);
  }
});

test("password checklist follows the policy", () => {
  const empty = passwordChecklist({ password: "", username: "merchantjoe", currentPassword: "" });
  assert.deepEqual(
    empty.map((i) => i.met),
    [false, false, false]
  );
  const good = passwordChecklist({ password: "Correct-Horse-9", username: "merchantjoe", currentPassword: "old-one-here" });
  assert.deepEqual(
    good.map((i) => [i.rule, i.met]),
    [
      ["min_length", true],
      ["contains_username", true],
      ["same_as_current", true],
    ]
  );
  const reused = passwordChecklist({ password: "merchantjoe!", username: "merchantjoe", currentPassword: "merchantjoe!" });
  assert.deepEqual(
    reused.map((i) => i.met),
    [true, false, false]
  );
});

test("change_password request schema", () => {
  const ok = AccountActionSchema.safeParse({
    action: "change_password",
    current_password: "old password",
    new_password: "Correct-Horse-9",
    otp_code: " 123456 ",
  });
  assert.equal(ok.success, true);
  if (ok.success) assert.equal(ok.data.otp_code, "123456");

  assert.equal(
    AccountActionSchema.safeParse({ action: "change_password", current_password: "x", new_password: "y" }).success,
    true
  );
  assert.equal(
    AccountActionSchema.safeParse({ action: "change_password", current_password: "x", new_password: "y", otp_code: "" })
      .success,
    true
  );

  const badCode = AccountActionSchema.safeParse({
    action: "change_password",
    current_password: "x",
    new_password: "y",
    otp_code: "12345",
  });
  assert.equal(badCode.success, false);
  if (!badCode.success) assert.equal(badCode.error.issues[0].message, "The code has 6 digits.");

  const missing = AccountActionSchema.safeParse({ action: "change_password", new_password: "Correct-Horse-9" });
  assert.equal(missing.success, false);
  if (!missing.success) assert.equal(missing.error.issues[0].message, "Enter your current password.");

  assert.equal(AccountActionSchema.safeParse({ action: "change_email", email: "a@b.c" }).success, false);
  // Longer than sign-in accepts: refused before any hashing.
  assert.equal(
    AccountActionSchema.safeParse({ action: "change_password", current_password: "x".repeat(129), new_password: "y" })
      .success,
    false
  );
});

test("security notice: names the action, the address and the time, never a secret", () => {
  const lines = accountSecurityNoticeLines({
    title: "password changed",
    username: "merchantjoe",
    ip: "203.0.113.7",
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    nowIso: "2026-11-30T14:05:09.000Z",
  });
  assert.equal(lines[0], "Payvify security: password changed");
  assert.equal(lines[1], "Account: merchantjoe");
  assert.ok(lines.some((l) => l === "From: 203.0.113.7 (Chrome on Windows)"));
  assert.ok(lines.some((l) => l === "Time: 2026-11-30 14:05 UTC"));
  assert.ok(lines.every((l) => !/undefined|null/.test(l)));

  const withDetail = accountSecurityNoticeLines({
    title: "API key shown",
    username: "merchantjoe",
    detail: "Store: Coffee shop",
    ip: "",
    userAgent: null,
  });
  assert.ok(withDetail.includes("Store: Coffee shop"));
  assert.ok(withDetail.includes("From: unknown address (unknown)"));
});

test("sign-in events: success, failure and lock-out", () => {
  assert.deepEqual(describeLoginEvent("LOGIN_SUCCESS"), { outcome: "success", label: "Signed in" });
  assert.equal(describeLoginEvent("LOGIN_2FA_VERIFIED")?.outcome, "success");
  assert.equal(describeLoginEvent("LOGIN_FAILED_BAD_CREDENTIALS")?.label, "Wrong password or personal access key");
  assert.equal(describeLoginEvent("LOGIN_FAILED_SOMETHING_NEW")?.outcome, "failure");
  assert.equal(describeLoginEvent("LOGIN_2FA_FAILED")?.outcome, "failure");
  assert.equal(describeLoginEvent("LOGIN_2FA_LOCKED")?.outcome, "locked");
  // Intermediate steps are not sign-ins.
  assert.equal(describeLoginEvent("LOGIN_2FA_CHALLENGE_ISSUED"), null);
  assert.equal(describeLoginEvent("MERCHANT_STORE_CREATED"), null);
});

test("account activity covers keys, wallets, 2FA, Telegram and the password", () => {
  for (const type of [
    "MERCHANT_API_SECRET_REVEALED",
    "MERCHANT_API_KEY_ROTATED",
    "MERCHANT_WEBHOOK_SECRET_ROTATED",
    "MERCHANT_PAYOUT_WALLET_UPDATED",
    "MERCHANT_CALLBACK_URL_UPDATED",
    "MERCHANT_WEBHOOK_TEST_SENT",
    "USER_2FA_ENABLED",
    "USER_2FA_DISABLED",
    "TELEGRAM_LINKED",
    "TELEGRAM_UNLINKED",
    "USER_PASSWORD_CHANGED",
  ]) {
    assert.ok(ACCOUNT_ACTIVITY_EVENT_TYPES.includes(type), type);
  }
  // Sign-ins have their own table.
  assert.ok(!ACCOUNT_ACTIVITY_EVENT_TYPES.some((t) => t.startsWith("LOGIN_")));
  assert.equal(describeActivityEvent("USER_PASSWORD_CHANGE_REJECTED").refused, true);
  assert.equal(describeActivityEvent("SOMETHING_ELSE").label, "SOMETHING_ELSE");
  for (const meta of Object.values(ACCOUNT_ACTIVITY_EVENTS)) {
    assert.match(meta.label, /^[A-Z]/);
  }
});

test("user agents: browser and operating system", () => {
  assert.deepEqual(
    describeUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    { browser: "Chrome", os: "Windows" }
  );
  assert.deepEqual(
    describeUserAgent(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"
    ),
    { browser: "Safari", os: "iOS" }
  );
  assert.deepEqual(
    describeUserAgent("Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0"),
    { browser: "Firefox", os: "Linux" }
  );
  assert.deepEqual(
    describeUserAgent(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0"
    ),
    { browser: "Edge", os: "macOS" }
  );
  assert.deepEqual(
    describeUserAgent(
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
    ),
    { browser: "Chrome", os: "Android" }
  );
  assert.deepEqual(describeUserAgent("curl/8.5.0"), { browser: "Other client", os: "Unknown" });
  assert.deepEqual(describeUserAgent(""), { browser: "Unknown", os: "Unknown" });
  assert.deepEqual(describeUserAgent(null), { browser: "Unknown", os: "Unknown" });
  assert.equal(classifyOperatingSystem("Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)"), "ChromeOS");
});

test("security tables: UTC times, parsed devices, and stored text escaped", () => {
  const rows = [
    {
      id: "sec_1",
      event_type: "LOGIN_FAILED_BAD_CREDENTIALS",
      ip_address: "203.0.113.7",
      user_agent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
      severity: "warning",
      details: 'Invalid password for "<img src=x onerror=alert(1)>".',
      created_at: "2026-11-30T14:05:09.000Z",
    },
    {
      id: "sec_2",
      event_type: "LOGIN_2FA_VERIFIED",
      ip_address: "104.16.0.10",
      user_agent: null,
      severity: "info",
      details: "ok",
      created_at: "2026-11-29T08:00:00.000Z",
    },
  ];
  const signIns = renderToStaticMarkup(createElement(SignInTable, { rows }));
  assert.match(signIns, /30 Nov 2026, 14:05:09 UTC/);
  assert.match(signIns, /Wrong password or personal access key/);
  assert.match(signIns, /Signed in with a 2FA code/);
  assert.match(signIns, />Chrome</);
  assert.match(signIns, />Windows</);
  assert.match(signIns, /Cloudflare edge address/);

  const activity = renderToStaticMarkup(
    createElement(ActivityTable, {
      rows: [{ ...rows[0], event_type: "MERCHANT_API_SECRET_REVEALED" }],
    })
  );
  assert.match(activity, /API key or webhook secret shown/);
  assert.ok(!activity.includes("<img"), "stored text must be escaped");
  assert.ok(activity.includes("&lt;img src=x onerror=alert(1)&gt;"));
  assert.match(activity, /Chrome on Windows/);
});

test("account activity lists every change Payvify support makes to the account (F6/F16)", () => {
  assert.equal(SUPPORT_IP_LABEL, ADMIN_CONSOLE_IP_LABEL);
  const written = Object.values(MERCHANT_TIMELINE_EVENTS);
  assert.equal(written.length, 11);
  for (const type of [
    "ADMIN_ACCOUNT_BANNED",
    "ADMIN_ACCOUNT_REINSTATED",
    "ADMIN_ACCOUNT_VERIFIED",
    "ADMIN_ACCOUNT_UNVERIFIED",
    "ADMIN_ACCOUNT_2FA_RESET",
    "ADMIN_STORE_API_KEY_ROTATED",
    "ADMIN_STORE_WEBHOOK_SECRET_ROTATED",
    "ADMIN_DIRECT_SETTLEMENT_CHANGED",
    "ADMIN_FEE_BALANCE_ADJUSTED",
    "ADMIN_FEE_BALANCE_LIMIT_CHANGED",
    "ADMIN_EMAIL_REVEALED",
  ]) {
    assert.ok(written.includes(type as (typeof written)[number]), `${type} is written by the admin side`);
  }
  // Every event the admin side writes under the merchant's user id is read by the page, with a plain label.
  for (const type of written) {
    assert.ok(ACCOUNT_ACTIVITY_EVENT_TYPES.includes(type), `${type} is listed`);
    const meta = describeActivityEvent(type);
    assert.notEqual(meta.label, type, `${type} has a label`);
    assert.match(meta.label, /^[A-Z].* by Payvify support$/, type);
    assert.equal(meta.bySupport, true, type);
  }
  assert.deepEqual(Object.keys(SUPPORT_ACTIVITY_EVENTS).sort(), [...written].sort());
  assert.equal(describeActivityEvent("ADMIN_ACCOUNT_2FA_RESET").category, "two_factor");
  assert.equal(describeActivityEvent("ADMIN_STORE_API_KEY_ROTATED").category, "keys");
  assert.equal(describeActivityEvent("ADMIN_STORE_WEBHOOK_SECRET_ROTATED").category, "keys");
  assert.equal(describeActivityEvent("ADMIN_ACCOUNT_BANNED").refused, true);
  // A changed fee balance limit reads as Payvify support's doing, never naming the operator.
  assert.deepEqual(describeActivityEvent("ADMIN_FEE_BALANCE_LIMIT_CHANGED"), {
    label: "Fee balance limit changed by Payvify support",
    category: "account",
    bySupport: true,
  });
  // The account's own actions are not marked as support actions.
  assert.equal(isSupportActivity({ event_type: "MERCHANT_API_KEY_ROTATED", ip_address: "203.0.113.7" }), false);
  assert.equal(isSupportActivity({ event_type: "ADMIN_EMAIL_REVEALED", ip_address: "admin-console" }), true);
  assert.equal(isSupportActivity({ event_type: "SOMETHING_ELSE", ip_address: "admin-console" }), true);
});

test("security tables: a support action reads Payvify support, never admin-console", () => {
  const supportRow = {
    id: "sec_9",
    event_type: "ADMIN_STORE_API_KEY_ROTATED",
    ip_address: "admin-console",
    user_agent: null,
    severity: "warning",
    details: merchantTimelineDetails("apiKeyRotated", { storeName: "Coffee", storeId: "mrc_0123456789abcdef0123" }),
    created_at: "2026-11-30T14:05:09.000Z",
  };
  const activity = renderToStaticMarkup(createElement(ActivityTable, { rows: [supportRow] }));
  assert.match(activity, /API key replaced by Payvify support/);
  assert.match(activity, /was replaced by Payvify support\. The previous key no longer works/);
  assert.match(activity, /<td data-label="IP address"><span class="text-xs">Payvify support<\/span><\/td>/);
  assert.match(activity, /<td data-label="Device" class="[^"]*">Payvify support<\/td>/);
  assert.ok(!activity.includes("admin-console"));
  assert.ok(!activity.includes("Unknown"));

  // Defensive: even a sign-in row with that marker never shows it.
  const signIns = renderToStaticMarkup(
    createElement(SignInTable, { rows: [{ ...supportRow, event_type: "LOGIN_SUCCESS" }] })
  );
  assert.ok(!signIns.includes("admin-console"));
  assert.match(signIns, /Payvify support/);

  assert.deepEqual(describeIpAddress("admin-console"), { text: "Payvify support", isAddress: false, note: null });
  assert.deepEqual(describeIpAddress(" 203.0.113.7 "), { text: "203.0.113.7", isAddress: true, note: null });
  assert.equal(describeIpAddress("104.16.0.10").isAddress, true);
  assert.match(String(describeIpAddress("104.16.0.10").note), /Cloudflare/);
  assert.deepEqual(describeIpAddress(null), { text: "Unknown", isAddress: false, note: null });
});

test("security queries: support rows are activity, never sign-ins (F16)", () => {
  const placeholders = (sql: string) => Math.max(0, ...[...sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1])));
  const signInStatements = [signInCountStatement("usr_1"), signInPageStatement("usr_1", 2), lastSignInStatement("usr_1")];
  for (const s of signInStatements) {
    assert.match(s.text, /WHERE user_id = \$1 /);
    assert.match(s.text, /AND ip_address <> \$\d+::text/);
    assert.ok(s.values.includes("admin-console"), "the support marker is excluded");
    assert.equal(placeholders(s.text), s.values.length);
  }
  assert.deepEqual(signInPageStatement("usr_1", 2).values.slice(-2), [20, 20]);

  for (const s of [activityCountStatement("usr_1"), activityPageStatement("usr_1", 1)]) {
    assert.match(s.text, /WHERE user_id = \$1 AND event_type = ANY\(\$2::text\[\]\)/);
    const types = s.values[1] as string[];
    for (const type of Object.values(MERCHANT_TIMELINE_EVENTS)) assert.ok(types.includes(type), type);
    assert.ok(types.includes("MERCHANT_API_KEY_ROTATED"));
    assert.equal(placeholders(s.text), s.values.length);
  }
});

test("addresses and email are shown safely", () => {
  assert.equal(maskEmail("joe.merchant@example.com"), "j***@example.com");
  assert.equal(maskEmail("  a@b.io "), "a***@b.io");
  assert.equal(maskEmail(""), "");
  assert.equal(maskEmail(null), "");
  assert.equal(maskEmail("not-an-email"), "***");
  assert.equal(maskEmail("@example.com"), "***");
  assert.equal(ipAddressNote("203.0.113.7"), null);
  assert.match(String(ipAddressNote("104.16.0.10")), /Cloudflare/);
  assert.equal(ipAddressNote(""), "Not recorded");
});
