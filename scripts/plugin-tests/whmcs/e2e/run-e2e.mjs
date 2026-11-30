#!/usr/bin/env node
// End-to-end run of the Payvify WHMCS module against the mock Payvify API.
//
// No licensed WHMCS exists in Docker, so a fake WHMCS root (e2e/whmcs-root:
// init.php, viewinvoice.php, crons/cron.php) loads the harness stubs with a
// JSON-file store, and PHP's built-in server serves it together with the REAL
// module files (pay.php, return.php, callback/payvify.php, the hooks). The mock
// API (scripts/plugin-mock-api/server.mjs) runs on the host and sends signed
// webhooks to the module's callback URL.
//
//   node scripts/plugin-tests/whmcs/e2e/run-e2e.mjs
//
// Ports and names: mock 4105, web 127.0.0.1:8085, container pv-wh-web (removed at the end).
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../..", import.meta.url)).replace(/[\\/]$/, "");
const DOCKER = process.env.DOCKER_BIN || (process.platform === "win32" ? "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe" : "docker");
const IMAGE = process.env.PHP_IMAGE || "php:8.3-cli";
const MOCK_PORT = 4105;
const WEB_PORT = 8085;
const NAME = "pv-wh-web";
const KEY = "pvf_live_" + "0123456789abcdef".repeat(3);
const SECRET = "whsec_" + "00112233445566778899aabbccddeeff00112233445566ff";
const API_BASE = `http://host.docker.internal:${MOCK_PORT}`;
const SYSTEM_URL = `http://127.0.0.1:${WEB_PORT}/`;
const MOCK = `http://127.0.0.1:${MOCK_PORT}`;

const state = mkdtempSync(join(tmpdir(), "payvify-whmcs-e2e-"));
const DB = join(state, "db.json");
const LOG = join(state, "log.jsonl");
const results = [];
let mock = null;

function check(name, condition, detail = "") {
  results.push({ name, ok: Boolean(condition), detail });
  console.log(`  ${condition ? "ok  " : "FAIL"} ${name}${condition || !detail ? "" : `\n       ${detail}`}`);
}

function docker(args, opts = {}) {
  return spawnSync(DOCKER, args, { encoding: "utf8", env: { ...process.env, MSYS_NO_PATHCONV: "1" }, ...opts });
}

function table(rows) {
  return { rows: Object.fromEntries(rows.map((r) => [String(r.id), r])), auto: Math.max(0, ...rows.map((r) => r.id)), unique: [], columns: [] };
}

function seed() {
  const invoice = (id, userid, total) => ({ id, userid, invoicenum: "", status: "Unpaid", total, paymentmethod: "payvify", datepaid: null });
  writeFileSync(DB, JSON.stringify({
    tblcurrencies: table([
      { id: 1, code: "USD", rate: "1.00000", default: 1 },
      { id: 2, code: "EUR", rate: "0.92000", default: 0 },
      { id: 3, code: "GBP", rate: "0.79000", default: 0 },
    ]),
    tblclients: table([{ id: 1, currency: 1 }, { id: 2, currency: 2 }, { id: 3, currency: 3 }]),
    tblinvoices: table([
      invoice(1001, 1, "25.00"),
      invoice(1002, 1, "40.00"),
      invoice(1003, 3, "79.00"),
      invoice(1004, 2, "18.50"),
      invoice(1005, 1, "12.00"),
    ]),
    tblaccounts: table([]),
    tblconfiguration: table([
      { id: 1, setting: "SystemURL", value: SYSTEM_URL },
      { id: 2, setting: "CompanyName", value: "E2E Hosting" },
    ]),
  }));
  writeFileSync(join(state, "params.json"), JSON.stringify({
    type: "Invoices", name: "Pay with crypto", paymentmethod: "payvify",
    apiKey: KEY, webhookSecret: SECRET, apiBase: API_BASE, coins: "customer", description: "", debug: "on",
    systemurl: SYSTEM_URL, companyname: "E2E Hosting", whmcsVersion: "8.13.1",
  }));
  writeFileSync(LOG, "");
}

const db = () => JSON.parse(readFileSync(DB, "utf8"));
const rows = (name) => Object.values(db()[name]?.rows ?? {});
const invoiceRow = (id) => rows("tblinvoices").find((r) => Number(r.id) === id);
const payments = (id) => rows("tblaccounts").filter((r) => Number(r.invoiceid) === id);
const mapping = (id) => rows("mod_payvify_invoices").filter((r) => Number(r.whmcs_invoice_id) === id).sort((a, b) => b.id - a.id);
const logs = () => readFileSync(LOG, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const activity = () => logs().filter((l) => l.log === "activity").map((l) => l.message).join("\n");

async function http(url, opts = {}) {
  const res = await fetch(url, { redirect: "manual", ...opts });
  return { status: res.status, location: res.headers.get("location"), text: await res.text() };
}

async function mockPost(path, body) {
  const res = await fetch(MOCK + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return res.json();
}

async function mockInvoicesFor(orderId) {
  const all = await (await fetch(`${MOCK}/__mock/invoices`)).json();
  return all.filter((i) => i.order_id === String(orderId));
}

async function clickPay(id) {
  const page = await http(`${SYSTEM_URL}viewinvoice.php?id=${id}`);
  const action = /<form method="post" action="([^"]+)"/.exec(page.text)?.[1]?.replace(/&amp;/g, "&");
  const token = /name="token" value="([a-f0-9]{64})"/.exec(page.text)?.[1];
  if (!action || !token) throw new Error(`no Pay now form on invoice ${id}: ${page.text.slice(0, 400)}`);
  return http(action, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ invoiceid: String(id), token }).toString(),
  });
}

/** The cron check only takes invoices not checked for 4 minutes: age the checks. */
function ageChecks() {
  const data = db();
  const old = new Date(Date.now() - 10 * 60_000).toISOString().replace("T", " ").slice(0, 19);
  for (const row of Object.values(data.mod_payvify_invoices?.rows ?? {})) row.last_checked_at = old;
  writeFileSync(DB, JSON.stringify(data));
}

function runCron() {
  const res = docker(["exec", NAME, "php", "/whmcs/crons/cron.php"]);
  return `${res.stdout}${res.stderr}`;
}

async function waitFor(url, label) {
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`${label} did not start (${url})`);
}

async function main() {
  seed();
  mock = spawn(process.execPath, [join(ROOT, "scripts", "plugin-mock-api", "server.mjs"), "--port", String(MOCK_PORT), "--key", KEY, "--secret", SECRET, "--public-url", API_BASE], { stdio: "ignore" });
  docker(["rm", "-f", NAME]);
  const run = docker([
    "run", "-d", "--name", NAME,
    "-p", `127.0.0.1:${WEB_PORT}:8080`,
    "--add-host=host.docker.internal:host-gateway",
    "-e", "PAYVIFY_HARNESS_DB=/state/db.json",
    "-e", "PAYVIFY_HARNESS_LOG=/state/log.jsonl",
    "-v", `${ROOT}/plugins/whmcs/package:/pkg:ro`,
    "-v", `${ROOT}/scripts/plugin-tests/whmcs/e2e/whmcs-root:/e2e:ro`,
    "-v", `${ROOT}/scripts/plugin-tests/whmcs/unit:/harness:ro`,
    "-v", `${state}:/state`,
    IMAGE, "sh", "-c",
    "mkdir -p /whmcs && cp -r /pkg/. /whmcs/ && cp -r /e2e/. /whmcs/ && cp /harness/stubs.php /whmcs/harness-stubs.php && exec php -S 0.0.0.0:8080 -t /whmcs",
  ]);
  if (run.status !== 0) throw new Error(`docker run failed: ${run.stderr}`);
  await waitFor(`${MOCK}/__mock/health`, "mock API");
  await waitFor(`${SYSTEM_URL}viewinvoice.php?id=0`, "fake WHMCS");

  // 1. Pay now creates exactly one invoice, with the right fields, and reuses it.
  const page = await http(`${SYSTEM_URL}viewinvoice.php?id=1001`);
  check("invoice page shows the Pay now form", page.status === 200 && page.text.includes("modules/gateways/payvify/pay.php"), page.text.slice(0, 300));
  check("viewing the invoice creates no Payvify invoice", (await mockInvoicesFor(1001)).length === 0);
  const first = await clickPay(1001);
  check("Pay now redirects (303) to the Payvify payment page", first.status === 303 && first.location?.startsWith(`${API_BASE}/pay/inv_`), JSON.stringify(first));
  const [inv1] = await mockInvoicesFor(1001);
  check("the mock invoice has the amount, currency and order_id", inv1 && inv1.requested_amount === 25 && inv1.amount_currency === "USD" && inv1.order_id === "1001", JSON.stringify(inv1));
  check("callback_url and success_url point at the module", inv1?.callback_url === `${SYSTEM_URL}modules/gateways/callback/payvify.php` && inv1?.success_url?.startsWith(`${SYSTEM_URL}modules/gateways/payvify/return.php?invoiceid=1001&token=`), `${inv1?.callback_url} ${inv1?.success_url}`);
  check("metadata names the platform and plugin version", inv1?.metadata?.platform === "whmcs" && inv1?.metadata?.plugin_version === "1.0.0", JSON.stringify(inv1?.metadata));
  check("the customer chooses the coin (no network or currency sent)", inv1?.customer_rail === true && inv1?.network_filter === null && inv1?.currency_filter === null);
  const second = await clickPay(1001);
  check("a second click reuses the open invoice", second.location === first.location && (await mockInvoicesFor(1001)).length === 1, JSON.stringify(second));

  // 2. A signed webhook marks the invoice paid with the tx hash, once.
  const paid = await mockPost("/__mock/pay", { invoice_id: inv1.id });
  check("the webhook is answered 200 applied", paid.delivery?.http_status === 200 && paid.delivery.response_body.includes('"applied"'), JSON.stringify(paid.delivery));
  check("the WHMCS invoice is paid", invoiceRow(1001)?.status === "Paid");
  const p1 = payments(1001);
  check("one payment with the tx hash as transaction id, in the invoice amount", p1.length === 1 && p1[0].transid === paid.invoice.tx_hash && Number(p1[0].amountin) === 25 && p1[0].gateway === "payvify", JSON.stringify(p1));
  check("the Payvify invoice row is paid", mapping(1001)[0]?.status === "paid" && mapping(1001)[0]?.tx_hash === paid.invoice.tx_hash);
  check("the order note names coin, network and transaction", activity().includes(`Payvify payment confirmed: ${paid.invoice.pay_amount} USDC on Base. Transaction: ${paid.invoice.tx_hash}`), activity());
  const again = await mockPost("/__mock/webhook", { invoice_id: inv1.id });
  check("a repeated webhook is a no-op (200 already_applied)", again.http_status === 200 && again.response_body.includes("already_applied") && payments(1001).length === 1, JSON.stringify(again));

  // 3. Tampered deliveries are refused or only noted.
  await clickPay(1002);
  const [inv2] = await mockInvoicesFor(1002);
  await mockPost("/__mock/pay", { invoice_id: inv2.id, deliver: false });
  const badSig = await mockPost("/__mock/webhook", { invoice_id: inv2.id, tamper: "signature" });
  check("a wrong signature is refused with 401", badSig.http_status === 401, JSON.stringify(badSig));
  const stale = await mockPost("/__mock/webhook", { invoice_id: inv2.id, tamper: "stale_timestamp" });
  check("a stale timestamp is refused with 400", stale.http_status === 400, JSON.stringify(stale));
  const otherId = await mockPost("/__mock/webhook", { invoice_id: inv2.id, tamper: "invoice_id" });
  check("an invoice_id that is not the stored one is refused with 400", otherId.http_status === 400, JSON.stringify(otherId));
  check("nothing was recorded for the refused deliveries", payments(1002).length === 0 && invoiceRow(1002)?.status === "Unpaid");
  const amount = await mockPost("/__mock/webhook", { invoice_id: inv2.id, tamper: "amount" });
  check("an amount mismatch answers 200 and is only noted for review", amount.http_status === 200 && amount.response_body.includes("review") && payments(1002).length === 0 && invoiceRow(1002)?.status === "Unpaid", JSON.stringify(amount));
  check("the review note is in the Activity Log", activity().includes("Payvify payment on invoice #1002 needs a manual review"), activity());

  // 4. Webhook blocked: the cron check records the payment (GBP converted to USD).
  await clickPay(1003);
  const [inv3] = await mockInvoicesFor(1003);
  check("a GBP invoice is sent in USD at the WHMCS rate", inv3?.requested_amount === 100 && inv3?.amount_currency === "USD" && inv3?.metadata?.invoice_currency === "GBP", JSON.stringify(inv3));
  await mockPost("/__mock/pay", { invoice_id: inv3.id, deliver: false });
  ageChecks();
  const cron = runCron();
  check("the cron hook ran", cron.includes("cron done"), cron);
  check("the cron check recorded the payment in GBP", invoiceRow(1003)?.status === "Paid" && payments(1003).length === 1 && Number(payments(1003)[0].amountin) === 79, JSON.stringify(payments(1003)));

  // 5. Return page: the status is checked before the client sees the invoice.
  await clickPay(1004);
  const [inv4] = await mockInvoicesFor(1004);
  check("a EUR invoice is sent in EUR", inv4?.requested_amount === 18.5 && inv4?.amount_currency === "EUR", JSON.stringify(inv4));
  await mockPost("/__mock/pay", { invoice_id: inv4.id, deliver: false, currency: "EURC", network: "solana" });
  const back = await http(inv4.success_url);
  check("the return page redirects to the paid invoice", back.status === 303 && back.location === `${SYSTEM_URL}viewinvoice.php?id=1004&paymentsuccess=true`, JSON.stringify(back));
  check("and recorded the payment", invoiceRow(1004)?.status === "Paid" && Number(payments(1004)[0]?.amountin) === 18.5);
  const forged = await http(`${SYSTEM_URL}modules/gateways/payvify/return.php?invoiceid=1005&token=${"0".repeat(64)}`);
  check("a forged return link only shows the invoice", forged.status === 303 && forged.location === `${SYSTEM_URL}viewinvoice.php?id=1005`, JSON.stringify(forged));

  // 6. Expiry: a note, the invoice stays unpaid, the next click creates a new invoice.
  const firstClick = await clickPay(1005);
  const [inv5] = await mockInvoicesFor(1005);
  const expired = await mockPost("/__mock/expire", { invoice_id: inv5.id, deliver: true });
  check("the expiry webhook is answered 200", expired.delivery?.http_status === 200 && expired.delivery.response_body.includes("expired"), JSON.stringify(expired.delivery));
  check("the invoice stays unpaid with an expiry note", invoiceRow(1005)?.status === "Unpaid" && activity().includes("Payvify invoice expired without payment"), activity());
  const retry = await clickPay(1005);
  check("paying again creates a new Payvify invoice", retry.status === 303 && retry.location !== firstClick.location && (await mockInvoicesFor(1005)).length === 2, JSON.stringify(retry));

  // 7. Hygiene.
  const deliveries = await (await fetch(`${MOCK}/__mock/deliveries`)).json();
  check("the webhook never answers with a redirect", deliveries.every((d) => d.http_status < 300 || d.http_status >= 400), JSON.stringify(deliveries.map((d) => d.http_status)));
  const allLogs = readFileSync(LOG, "utf8");
  check("no API key or webhook secret in any log", !allLogs.includes(KEY) && !allLogs.includes(SECRET));
  const methodNotAllowed = await http(`${SYSTEM_URL}modules/gateways/callback/payvify.php`);
  check("a GET on the webhook is refused with 405", methodNotAllowed.status === 405, JSON.stringify(methodNotAllowed));
}

let crashed = null;
try {
  await main();
} catch (e) {
  crashed = e;
  console.error(`run-e2e: ${e instanceof Error ? e.stack : String(e)}`);
} finally {
  if (process.env.KEEP !== "1") {
    docker(["rm", "-f", NAME]);
    if (mock) mock.kill();
    if (existsSync(state)) rmSync(state, { recursive: true, force: true });
  } else {
    console.log(`kept: container ${NAME}, state ${state}`);
  }
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\nrun-e2e: ${results.length - failed} passed, ${failed} failed${crashed ? ", run aborted" : ""}`);
process.exit(failed || crashed ? 1 : 0);
