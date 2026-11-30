import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WELCOME_EMAIL_SUBJECT,
  buildWelcomeEmail,
  welcomeEmailBaseUrl,
  type WelcomeEmailDetails,
} from "../src/lib/welcome-email-template";
import {
  WELCOME_EMAIL_PER_ADDRESS,
  WELCOME_EMAIL_PER_HOUR,
  scrubEmailAddresses,
} from "../src/lib/welcome-email";

const details: WelcomeEmailDetails = {
  username: "acme.store",
  userId: "usr_0123456789abcdef",
  storeId: "mrc_fedcba9876543210",
  email: "owner@acme.example",
  registeredAt: "2026-11-29T18:42:07.123Z",
  feePercent: 0.5,
  feeBalanceLimitUsd: 5,
};

const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);

test("the email carries the account details the merchant needs", () => {
  const { subject, text, html } = buildWelcomeEmail(details, { baseUrl: "https://payvify.io" });
  assert.equal(subject, WELCOME_EMAIL_SUBJECT);
  for (const body of [text, html]) {
    assert.ok(body.includes("acme.store"), "username");
    assert.ok(body.includes("usr_0123456789abcdef"), "merchant ID");
    assert.ok(body.includes("mrc_fedcba9876543210"), "store ID");
    assert.ok(body.includes("owner@acme.example"), "the address it was sent to");
    assert.ok(body.includes("2026-11-29 18:42 UTC"), "registration time in UTC");
  }
});

test("the tier details, the three steps and the links are all there", () => {
  const { text, html } = buildWelcomeEmail(details, { baseUrl: "https://payvify.io" });
  for (const body of [text, html]) {
    assert.match(body, /Non-custodial\./);
    assert.match(body, /0\.50% per payment\./);
    assert.match(body, /once that balance reaches \$5/);
    assert.match(body, /No KYC or KYB\./);
    assert.match(body, /Configure your payout wallets\./);
    assert.match(body, /Link Telegram and your webhook\./);
    assert.match(body, /HMAC-SHA256/);
    assert.match(body, /Issue your first invoice\./);
    assert.match(body, /Didn(&#39;|')t create this account\?/i);
    assert.match(body, /We never ask for your password or your Personal Access API Key/);
  }
  assert.match(text, /^1\. Configure your payout wallets\./m);
  assert.match(text, /^3\. Issue your first invoice\./m);
  for (const url of ["https://payvify.io/dashboard", "https://payvify.io/guides", "https://payvify.io/docs"]) {
    assert.ok(text.includes(url), `text links ${url}`);
    assert.ok(hrefs(html).includes(url), `html links ${url}`);
  }
});

test("no password, no key, no white-label promise, no images, no emojis", () => {
  const { subject, text, html } = buildWelcomeEmail(details);
  const all = subject + text + html;
  assert.doesNotMatch(all, /white[- ]?label/i, "white-label is not offered yet");
  assert.doesNotMatch(html, /<img|<script|<iframe|<form/i);
  assert.doesNotMatch(text, /<[a-z][^>]*>/i, "the plain-text part has no markup");
  assert.equal(EMOJI.test(all), false);
  assert.doesNotMatch(subject, /acme/, "nothing the registrant typed is in the subject");
  for (const href of hrefs(html)) {
    assert.match(href, /^https:\/\/payvify\.io(\/|$)/, `only https links to payvify.io: ${href}`);
  }
});

test("values are escaped in the HTML", () => {
  const { html } = buildWelcomeEmail({ ...details, username: "a<b>&\"c'", email: "x@y.example" });
  assert.ok(html.includes("a&lt;b&gt;&amp;&quot;c&#39;"));
  assert.doesNotMatch(html, /a<b>/);
});

test("the fee line follows the platform setting", () => {
  const none = buildWelcomeEmail({ ...details, feePercent: 0 });
  assert.match(none.text, /No platform fee is charged at the moment\./);
  assert.doesNotMatch(none.text, /per payment\./);
  const one = buildWelcomeEmail({ ...details, feePercent: 1, feeBalanceLimitUsd: 7.5 });
  assert.match(one.text, /1\.00% per payment\./);
  assert.match(one.text, /reaches \$7\.50/);
  // The limit is written as on the public pages: whole dollars without cents, thousands separated.
  for (const [limit, shown] of [[150, "$150"], [1500, "$1,500"], [100_000, "$100,000"]] as const) {
    const email = buildWelcomeEmail({ ...details, feeBalanceLimitUsd: limit });
    for (const body of [email.text, email.html]) assert.ok(body.includes(`once that balance reaches ${shown}, `), `${limit}: ${shown}`);
  }
});

test("the sent email names the platform-wide fee balance limit, not a fixed $5", async () => {
  const { buildResolvedConfig } = await import("../src/lib/runtime-config");
  const { buildWelcomeEmailFor } = await import("../src/lib/welcome-email");
  const platform = {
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
  const params = {
    username: "acme.store",
    userId: "usr_0123456789abcdef",
    storeId: "mrc_fedcba9876543210",
    email: "owner@acme.example",
    registeredAt: "2026-11-29T18:42:07.123Z",
  };
  const saved = globalThis.__payvifyRuntimeConfigCache;
  try {
    globalThis.__payvifyRuntimeConfigCache = {
      expiresAt: Date.now() + 60_000,
      data: buildResolvedConfig(platform, { fee_balance_limit_usd: "12.5" }),
    };
    const raised = await buildWelcomeEmailFor(params);
    assert.match(raised.text, /once that balance reaches \$12\.50,/);
    assert.doesNotMatch(raised.text, /reaches \$5\b/);

    globalThis.__payvifyRuntimeConfigCache = {
      expiresAt: Date.now() + 60_000,
      data: buildResolvedConfig(platform, {}),
    };
    assert.match((await buildWelcomeEmailFor(params)).text, /once that balance reaches \$5,/, "the default while none is saved");
  } finally {
    globalThis.__payvifyRuntimeConfigCache = saved;
  }
});

test("links only ever point at an https origin", () => {
  assert.equal(welcomeEmailBaseUrl("https://payvify.io/"), "https://payvify.io");
  assert.equal(welcomeEmailBaseUrl("https://payvify.io/some/path"), "https://payvify.io");
  assert.equal(welcomeEmailBaseUrl("http://localhost:3000"), "https://payvify.io");
  assert.equal(welcomeEmailBaseUrl("https://user:pass@evil.example"), "https://payvify.io");
  assert.equal(welcomeEmailBaseUrl("javascript:alert(1)"), "https://payvify.io");
  assert.equal(welcomeEmailBaseUrl(""), "https://payvify.io");
  assert.equal(welcomeEmailBaseUrl(undefined), "https://payvify.io");
});

test("the preview is marked as one", () => {
  const preview = buildWelcomeEmail(details, { preview: true });
  assert.equal(preview.subject, `[Preview] ${WELCOME_EMAIL_SUBJECT}`);
  assert.match(preview.text, /^Preview: this is the welcome email new merchants receive\./);
  assert.match(preview.html, /Preview: this is the welcome email new merchants receive\./);
  assert.doesNotMatch(buildWelcomeEmail(details).html, /Preview:/);
});

test("limits: one per address per day, thirty per hour", () => {
  assert.deepEqual(WELCOME_EMAIL_PER_ADDRESS, { max: 1, windowMs: 86_400_000 });
  assert.deepEqual(WELCOME_EMAIL_PER_HOUR, { max: 30, windowMs: 3_600_000 });
});

test("addresses never reach the log", () => {
  assert.equal(
    scrubEmailAddresses('Resend HTTP 422: {"message":"Invalid `to` field: Bob.Smith+shop@mail.example.co"}'),
    'Resend HTTP 422: {"message":"Invalid `to` field: [address]"}'
  );
  assert.equal(scrubEmailAddresses("The payvify.io domain is not verified."), "The payvify.io domain is not verified.");
});
