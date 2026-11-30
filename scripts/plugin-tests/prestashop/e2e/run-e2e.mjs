#!/usr/bin/env node
// End-to-end test of the Payvify PrestaShop module: a real PrestaShop 8.2 in
// Docker, the mock Payvify API on the host, real HTTP requests to the shop
// (customer login, cart, checkout, return page, webhook, cron, back office).
//
//   node scripts/plugin-tests/prestashop/e2e/run-e2e.mjs --up        create the containers (pv-ps-*), install PrestaShop
//   node scripts/plugin-tests/prestashop/e2e/run-e2e.mjs [--zip <file>]  run the scenario (module from the zip, or from plugins/prestashop/package)
//   node scripts/plugin-tests/prestashop/e2e/run-e2e.mjs --down      remove the containers, network and volumes
//
// Ports: shop 8082, mock API 4102. Nothing here talks to payvify.io or to the
// project's database: the shop and its MariaDB live only in the containers.
import { spawn, spawnSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../../..");
const PACKAGE_DIR = join(ROOT, "plugins", "prestashop", "package", "payvify");
const DOCKER = process.env.DOCKER_BIN || (process.platform === "win32" ? "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe" : "docker");
// Defaults: PrestaShop 8.2 on port 8082. For PrestaShop 9 use for example
// PV_PS_WEB=pv-ps-web9 PV_PS_PORT=8092 PV_PS_IMAGE=prestashop/prestashop:9.0-apache PV_PS_DB_NAME=prestashop9
const WEB = process.env.PV_PS_WEB || "pv-ps-web";
const DB = "pv-ps-db";
const NET = "pv-ps-net";
const PORT = process.env.PV_PS_PORT || "8082";
const SHOP = `http://localhost:${PORT}`;
const PS_IMAGE = process.env.PV_PS_IMAGE || "prestashop/prestashop:8.2-apache";
const DB_NAME = process.env.PV_PS_DB_NAME || "prestashop";
const ADMIN_DIR = "admin-pv";
const ADMIN_EMAIL = "admin@example.com";
const ADMIN_PASSWORD = "pvps-admin-local1";
const CUSTOMER_PASSWORD = "pvps-customer-1";
const MOCK_PORT = 4102;
const MOCK = `http://127.0.0.1:${MOCK_PORT}`;
const MOCK_FROM_SHOP = `http://host.docker.internal:${MOCK_PORT}`;
const KEY = "pvf_live_" + randomBytes(24).toString("hex");
const SECRET = "whsec_" + randomBytes(24).toString("hex");
const OTHER_KEY = "pvf_live_" + randomBytes(24).toString("hex");
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
// Git Bash rewrites absolute container paths; this keeps them as they are.
const ENV = { ...process.env, MSYS_NO_PATHCONV: "1" };

function docker(list, { input, allowFail = false } = {}) {
  const r = spawnSync(DOCKER, list, { encoding: "utf8", env: ENV, input, maxBuffer: 32 * 1024 * 1024 });
  if (r.error) throw r.error;
  if (r.status !== 0 && !allowFail) throw new Error(`docker ${list.join(" ")} failed: ${r.stderr || r.stdout}`);
  return r;
}

function driver(cmd, ...rest) {
  const extra = rest.map((a) => (typeof a === "string" ? a : JSON.stringify(a)));
  const r = docker(["exec", "-u", "www-data", WEB, "php", "/tmp/pv-ps-tests/driver.php", cmd, ...extra], { allowFail: true });
  const line = (r.stdout || "").trim().split("\n").filter(Boolean).pop() || "";
  try {
    return JSON.parse(line);
  } catch {
    throw new Error(`driver ${cmd} gave no JSON: ${(r.stdout || "").slice(0, 800)} ${(r.stderr || "").slice(0, 800)}`);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- stack
async function up() {
  docker(["network", "create", NET], { allowFail: true });
  const dbExists = docker(["inspect", DB], { allowFail: true }).status === 0;
  if (!dbExists) {
    docker(["run", "-d", "--name", DB, "--network", NET, "--restart", "unless-stopped", "-e", "MARIADB_ROOT_PASSWORD=pvps-root-local", "-e", "MARIADB_DATABASE=prestashop",
      "-e", "MARIADB_USER=ps", "-e", "MARIADB_PASSWORD=pvps-local", "--memory", "768m", process.env.PV_PS_DB_IMAGE || "mariadb:11"]);
    await sleep(15000);
  }
  docker(["exec", DB, "mariadb", "-uroot", "-ppvps-root-local", "-e", `CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\`; GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO 'ps'@'%'; FLUSH PRIVILEGES;`]);
  docker(["run", "-d", "--name", WEB, "--network", NET, "--restart", "unless-stopped", "-p", `${PORT}:80`, "-e", `DB_SERVER=${DB}`, "-e", `DB_NAME=${DB_NAME}`, "-e", "DB_USER=ps",
    "-e", "DB_PASSWD=pvps-local", "-e", "DB_PREFIX=ps_", "-e", "PS_INSTALL_AUTO=1", "-e", `PS_DOMAIN=localhost:${PORT}`, "-e", `PS_FOLDER_ADMIN=${ADMIN_DIR}`,
    "-e", "PS_FOLDER_INSTALL=install-pv", "-e", "PS_COUNTRY=US", "-e", "PS_LANGUAGE=en", "-e", "PS_ENABLE_SSL=0", "-e", "PS_DEV_MODE=0",
    "-e", `ADMIN_MAIL=${ADMIN_EMAIL}`, "-e", `ADMIN_PASSWD=${ADMIN_PASSWORD}`, "--memory", "1536m", PS_IMAGE]);
  for (let i = 0; i < 120; i++) {
    await sleep(5000);
    try {
      const r = await fetch(SHOP + "/", { redirect: "manual" });
      if (r.status === 200) {
        console.log("PrestaShop is up");
        return;
      }
    } catch {
      // still installing
    }
  }
  throw new Error("PrestaShop did not come up in 10 minutes");
}

function down() {
  docker(["rm", "-f", "-v", "pv-ps-web", "pv-ps-web9", WEB, DB], { allowFail: true });
  docker(["network", "rm", NET], { allowFail: true });
  console.log(`removed ${[...new Set(["pv-ps-web", "pv-ps-web9", WEB])].join(", ")}, ${DB}, ${NET}`);
}

// ---------------------------------------------------------------- results
const results = [];
function check(name, ok, details = "") {
  results.push({ name, ok: Boolean(ok), details });
  console.log(`${ok ? "  PASS" : "  FAIL"} ${name}${!ok && details ? `\n       ${String(details).slice(0, 600)}` : ""}`);
  return Boolean(ok);
}

// ---------------------------------------------------------------- HTTP with cookies
/**
 * Apache closes idle keep-alive connections after 5 s; when Node reuses one at
 * that moment the request fails before it reaches PHP. Retry once in that case.
 */
async function fetchWithRetry(url, init) {
  try {
    return await fetch(url, init);
  } catch (e) {
    const code = e && e.cause && (e.cause.code || e.cause.name);
    if (!/UND_ERR_SOCKET|ECONNRESET|EPIPE|SocketError/.test(String(code))) {
      throw new Error(`${init.method || "GET"} ${url}: ${e.message} (${code || "no cause"})`);
    }
    await sleep(200);
    return fetch(url, init);
  }
}

class Session {
  constructor(base) {
    this.base = base;
    this.cookies = new Map();
  }
  header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  keep(res) {
    for (const raw of res.headers.getSetCookie()) {
      const pair = raw.split(";")[0];
      const i = pair.indexOf("=");
      const name = pair.slice(0, i).trim();
      const value = pair.slice(i + 1).trim();
      if (!value || value === "deleted" || /expires=thu, 01[- ]jan[- ]1970/i.test(raw)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
  async request(method, path, { form, json, raw, headers = {} } = {}) {
    const url = path.startsWith("http") ? path : this.base + path;
    const h = { ...headers };
    if (this.cookies.size) h.cookie = this.header();
    let body;
    if (form) {
      body = new URLSearchParams(Object.entries(form).map(([k, v]) => [k, String(v)])).toString();
      h["content-type"] = "application/x-www-form-urlencoded";
    } else if (json !== undefined) {
      body = JSON.stringify(json);
      h["content-type"] = "application/json";
    } else if (raw !== undefined) {
      body = raw;
    }
    const res = await fetchWithRetry(url, { method, headers: h, body, redirect: "manual" });
    this.keep(res);
    return { status: res.status, location: res.headers.get("location"), headers: res.headers, text: await res.text(), url };
  }
  /** GET and follow redirects that stay on the shop. */
  async follow(path, max = 6) {
    let res = await this.request("GET", path);
    for (let i = 0; i < max && res.status >= 300 && res.status < 400 && res.location; i++) {
      const next = new URL(res.location, res.url).toString();
      if (!next.startsWith(this.base)) break;
      res = await this.request("GET", next);
    }
    return res;
  }
}

async function mockPost(path, body) {
  const r = await fetchWithRetry(MOCK + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return r.json();
}
async function mockInvoices() {
  return (await fetchWithRetry(MOCK + "/__mock/invoices", { method: "GET" })).json();
}

function sign(raw) {
  return "sha256=" + createHmac("sha256", SECRET).update(raw).digest("hex");
}

async function staticToken(session) {
  const home = await session.follow("/");
  const m = home.text.match(/"static_token":"([a-f0-9]+)"/);
  if (!m) throw new Error("no static_token on the home page");
  return m[1];
}

/** Customer places an order with Payvify through the real storefront. */
async function placeOrder(session, { currencyId, productId = 6, qty = 1 }) {
  await session.follow(`/?SubmitCurrency=1&id_currency=${currencyId}`);
  const token = await staticToken(session);
  const add = await session.request("POST", "/cart", { form: { token, id_product: productId, id_customization: 0, qty, add: 1, action: "update", ajax: 1 } });
  if (add.status !== 200) throw new Error(`add to cart answered ${add.status}`);
  const cart = driver("finalize-cart", { id_customer: 2, id_carrier: 2 });
  if (cart.error) throw new Error(cart.error);
  const before = (await mockInvoices()).length;
  const pay = await session.request("POST", "/module/payvify/redirect", { form: { submit: 1 } });
  const order = driver("latest-order", "2");
  const invoices = await mockInvoices();
  return { cart, pay, idOrder: order.id_order, invoice: invoices.length > before ? invoices[invoices.length - 1] : null, invoiceCount: invoices.length };
}

function noteTexts(dump) {
  return (dump.notes || []).map((n) => `${n.kind}: ${n.message}`);
}

// ---------------------------------------------------------------- scenario
async function scenario() {
  const zip = option("--zip");
  console.log(`module source: ${zip ? zip : PACKAGE_DIR}`);

  // Install (fresh folder each run only when the module is not installed yet).
  docker(["exec", WEB, "mkdir", "-p", "/tmp/pv-ps-tests"]);
  docker(["cp", join(HERE, "driver.php"), `${WEB}:/tmp/pv-ps-tests/driver.php`]);
  let beforeReinstall = null;
  if (flag("--reinstall")) {
    beforeReinstall = driver("module-state");
    if (beforeReinstall.installed) {
      const un = docker(["exec", "-u", "www-data", "-w", "/var/www/html", WEB, "php", "bin/console", "prestashop:module", "uninstall", "payvify"], { allowFail: true });
      const after = driver("module-state");
      const keys = driver("config-values", ["PAYVIFY_API_KEY", "PAYVIFY_WEBHOOK_SECRET", "PAYVIFY_OS_AWAITING"]);
      check("uninstall succeeds and removes the settings, including the key and secret", /succeeded/i.test(un.stdout) && !after.installed && !keys.PAYVIFY_API_KEY && !keys.PAYVIFY_WEBHOOK_SECRET, un.stdout + un.stderr);
      check("uninstall keeps the Payvify tables and the order status", JSON.stringify(after.tables).includes("ps_payvify_order") && Number(keys.PAYVIFY_OS_AWAITING) === beforeReinstall.awaiting_state, JSON.stringify({ tables: after.tables, keys }));
    }
  }
  if (zip) {
    docker(["cp", resolve(zip), `${WEB}:/tmp/pv-ps-tests/payvify.zip`]);
    docker(["exec", WEB, "php", "-r", "$z = new ZipArchive(); if ($z->open('/tmp/pv-ps-tests/payvify.zip') !== true) exit(2); $z->extractTo('/var/www/html/modules/'); $z->close();"]);
  } else {
    docker(["cp", PACKAGE_DIR, `${WEB}:/var/www/html/modules/`]);
  }
  docker(["exec", WEB, "chown", "-R", "www-data:www-data", "/var/www/html/modules/payvify"]);
  const already = driver("module-state");
  if (!already.installed) {
    const r = docker(["exec", "-u", "www-data", "-w", "/var/www/html", WEB, "php", "bin/console", "prestashop:module", "install", "payvify"], { allowFail: true });
    check("module installs with bin/console prestashop:module install", /succeeded/i.test(r.stdout), r.stdout + r.stderr);
  } else {
    console.log("  (module already installed; files refreshed)");
  }

  const state = driver("module-state");
  console.log(`  PrestaShop ${state.ps_version}, PHP ${state.php_version}`);
  if (beforeReinstall && beforeReinstall.installed) {
    check("reinstall reuses the existing \"Awaiting Payvify payment\" status", state.awaiting_state === beforeReinstall.awaiting_state, `${state.awaiting_state} vs ${beforeReinstall.awaiting_state}`);
  }
  check("module is installed and active, version 1.0.0", state.installed && state.active && state.version === "1.0.0", JSON.stringify(state));
  check("all hooks are registered", Object.values(state.hooks || {}).every(Boolean) && Object.keys(state.hooks || {}).length === 5, JSON.stringify(state.hooks));
  check("order status \"Awaiting Payvify payment\" exists (not logable, not paid, unremovable, colour set)",
    state.awaiting_state > 0 && state.awaiting_state_flags && !state.awaiting_state_flags.logable && !state.awaiting_state_flags.paid && state.awaiting_state_flags.unremovable && /^#[0-9A-F]{6}$/i.test(state.awaiting_state_flags.color),
    JSON.stringify(state));
  check("tables ps_payvify_order and ps_payvify_note exist", JSON.stringify(state.tables).includes("ps_payvify_order") && JSON.stringify(state.tables).includes("ps_payvify_note"));
  check("cron token and signing key were generated", state.cron_token_set && state.signing_key_set, JSON.stringify(state));
  if (!already.installed) {
    check("fresh install defaults: title \"Pay with crypto\", customer choice, https://payvify.io", state.title === "Pay with crypto" && state.coins === "customer_choice" && state.api_base === "https://payvify.io", JSON.stringify(state));
  }

  driver("configure", {
    PAYVIFY_ENABLED: "1",
    PAYVIFY_API_KEY: KEY,
    PAYVIFY_WEBHOOK_SECRET: SECRET,
    PAYVIFY_API_BASE: MOCK_FROM_SHOP,
    PAYVIFY_COINS: "customer_choice",
    PAYVIFY_DEBUG: "1",
    PS_SHOP_ENABLE: "1",
  });
  driver("prepare-customer", CUSTOMER_PASSWORD);
  const gbp = driver("add-currency", "GBP", "0.85");
  const ids = { EUR: state.currencies.EUR, USD: state.currencies.USD, GBP: gbp.id_currency };
  if (!ids.EUR || !ids.USD) throw new Error(`the shop needs EUR and USD: ${JSON.stringify(state.currencies)}`);
  // Expected conversion from the raw rates in the database (independent of the module code).
  const raw = driver("currency-rates");
  const rateOf = (iso) => (raw.default_id === ids[iso] ? 1 : Number(raw.rates[iso]));
  const usdPerGbp = rateOf("USD") / rateOf("GBP");

  // Test connection
  check("Test connection with the right key: valid", driver("test-connection").result === "valid");
  driver("configure", { PAYVIFY_API_KEY: OTHER_KEY });
  check("Test connection with an unknown key: invalid_key", driver("test-connection").result === "invalid_key");
  driver("configure", { PAYVIFY_API_KEY: KEY });

  // Customer logs in
  const customer = new Session(SHOP);
  await customer.follow("/login");
  const login = await customer.request("POST", "/login", { form: { back: "", email: "pub@prestashop.com", password: CUSTOMER_PASSWORD, submitLogin: 1 } });
  check("customer logs in", login.status === 302, `status ${login.status}`);

  // The real checkout: address and delivery steps, then the payment step must offer Payvify.
  await customer.follow(`/?SubmitCurrency=1&id_currency=${ids.USD}`);
  const cartToken = await staticToken(customer);
  await customer.request("POST", "/cart", { form: { token: cartToken, id_product: 6, id_customization: 0, qty: 1, add: 1, action: "update", ajax: 1 } });
  const addressStep = await customer.follow("/order");
  const idAddress = (addressStep.text.match(/name="id_address_delivery"[^>]*value="(\d+)"[^>]*checked/) || addressStep.text.match(/value="(\d+)"[^>]*name="id_address_delivery"[^>]*checked/) || [])[1]
    || String(driver("finalize-cart", { id_customer: 2, id_carrier: 2 }).id_address_delivery || "");
  await customer.request("POST", "/order", { form: { "confirm-addresses": 1, id_address_delivery: idAddress, id_address_invoice: idAddress } });
  await customer.request("POST", "/order", { form: { confirmDeliveryOption: 1, [`delivery_option[${idAddress}]`]: "2," } });
  const paymentStep = await customer.follow("/order");
  check("checkout payment step offers \"Pay with crypto\" with the description and posts to the module",
    paymentStep.text.includes("Pay with crypto") && paymentStep.text.includes("You choose the coin on the next page") && paymentStep.text.includes(`${SHOP}/module/payvify/redirect`),
    `address ${idAddress}; ${paymentStep.status}; has title ${paymentStep.text.includes("Pay with crypto")}`);

  // ---- Order A: USD, customer choice, paid by webhook
  const a = await placeOrder(customer, { currencyId: ids.USD });
  const aDump = driver("order", String(a.idOrder));
  const tokensA = driver("tokens", String(a.idOrder));
  check("A: checkout redirects to the Payvify payment page", a.pay.status === 302 && a.invoice && a.pay.location === `${MOCK_FROM_SHOP}/pay/${a.invoice.id}`, `${a.pay.status} ${a.pay.location}`);
  check("A: order created in Awaiting Payvify payment", aDump.current_state === aDump.awaiting_state && aDump.module === "payvify", JSON.stringify(aDump.history));
  check("A: invoice amount is the order total in USD", a.invoice && a.invoice.amount_currency === "USD" && Math.abs(a.invoice.requested_amount - Math.round(aDump.total_paid_tax_incl * 100) / 100) < 0.001,
    `${a.invoice && a.invoice.requested_amount} vs ${aDump.total_paid_tax_incl} ${aDump.currency}`);
  check("A: order_id is the PrestaShop order id as a string", a.invoice && a.invoice.order_id === String(a.idOrder), a.invoice && a.invoice.order_id);
  check("A: callback_url is the module webhook, success_url the return page", a.invoice && a.invoice.callback_url === tokensA.webhook_url && a.invoice.success_url === tokensA.return_url,
    a.invoice && `${a.invoice.callback_url} | ${a.invoice.success_url}`);
  check("A: success_url does not contain the order secure key", a.invoice && !a.invoice.success_url.includes(aDump.secure_key));
  check("A: metadata carries platform, versions, reference and shop URL",
    a.invoice && a.invoice.metadata.platform === "prestashop" && a.invoice.metadata.plugin_version === "1.0.0" && a.invoice.metadata.order_ref === aDump.reference && a.invoice.metadata.platform_version === state.ps_version && a.invoice.metadata.store_url.startsWith(SHOP),
    a.invoice && JSON.stringify(a.invoice.metadata));
  check("A: customer choice sends no network or currency", a.invoice && a.invoice.network_filter === null && a.invoice.currency_filter === null);
  check("A: description is \"Order #<ref> at <shop>\"", a.invoice && a.invoice.description === `Order #${aDump.reference} at ${state.shop_name}`, a.invoice && a.invoice.description);

  const reuse = await customer.request("GET", tokensA.pay_url);
  const countAfterReuse = (await mockInvoices()).length;
  check("A: the pay link reuses the open invoice (no second invoice)", reuse.status === 302 && reuse.location === a.pay.location && countAfterReuse === a.invoiceCount, `${reuse.status} ${reuse.location} count ${countAfterReuse}/${a.invoiceCount}`);
  const doubleSubmit = await customer.request("POST", "/module/payvify/redirect", { form: { submit: 1 } });
  check("A: a second Place order with the used cart does not create another invoice", (await mockInvoices()).length === a.invoiceCount, `status ${doubleSubmit.status}`);

  const paidA = await mockPost("/__mock/pay", { invoice_id: a.invoice.id });
  const aPaid = driver("order", String(a.idOrder));
  check("A: webhook answered 200 paid", paidA.delivery && paidA.delivery.http_status === 200 && /"result":"paid"/.test(paidA.delivery.response_body), JSON.stringify(paidA.delivery));
  check("A: order moved to Payment accepted", aPaid.current_state === aPaid.paid_state, JSON.stringify(aPaid.history));
  check("A: transaction id stored on the payment", aPaid.payments.length === 1 && aPaid.payments[0].transaction_id === paidA.invoice.tx_hash, JSON.stringify(aPaid.payments));
  check("A: note \"Payvify payment confirmed: <amount> <coin> on <network>. Transaction: <hash>\"",
    noteTexts(aPaid).some((n) => n.includes(`Payvify payment confirmed: ${paidA.invoice.pay_amount} ${paidA.invoice.currency} on Base. Transaction: ${paidA.invoice.tx_hash}`)), noteTexts(aPaid).join(" | "));
  check("A: internal order note written (PrestaShop 8)", (aPaid.internal_note || "").includes("Payvify payment confirmed"), aPaid.internal_note);
  check("A: invoice row is paid with network, coin and hash", aPaid.invoices[0].status === "paid" && aPaid.invoices[0].tx_hash === paidA.invoice.tx_hash && aPaid.invoices[0].network === "base");

  const again = await mockPost("/__mock/webhook", { invoice_id: a.invoice.id });
  const aAgain = driver("order", String(a.idOrder));
  check("A: a second paid webhook is a no-op (200, history and payments unchanged)",
    again.http_status === 200 && /already_paid/.test(again.response_body) && aAgain.history.length === aPaid.history.length && aAgain.payments.length === 1, `${again.http_status} ${again.response_body}`);

  const back = await customer.request("GET", tokensA.return_url);
  const confirmation = back.location ? await customer.follow(back.location) : { text: "" };
  check("A: return page redirects to the order confirmation", back.status === 302 && back.location === tokensA.confirmation_url, `${back.status} ${back.location}`);
  check("A: confirmation page says the payment was received", /Payment received/.test(confirmation.text));
  const badReturn = await customer.request("GET", tokensA.return_url.replace(/token=[a-f0-9]+/, "token=0000"));
  check("A: return page with a wrong token does not reveal the order", badReturn.status === 302 && !(badReturn.location || "").includes("order-confirmation"), badReturn.location);

  // ---- Order B: tampered webhooks
  const b = await placeOrder(customer, { currencyId: ids.USD, productId: 7 });
  const sigBad = await mockPost("/__mock/webhook", { invoice_id: b.invoice.id, status: "paid", tamper: "signature" });
  check("B: wrong signature is refused with 401", sigBad.http_status === 401, `${sigBad.http_status} ${sigBad.response_body}`);
  const stale = await mockPost("/__mock/webhook", { invoice_id: b.invoice.id, status: "paid", tamper: "stale_timestamp" });
  check("B: stale timestamp is refused with 400", stale.http_status === 400 && /timestamp/i.test(stale.response_body), `${stale.http_status} ${stale.response_body}`);
  const otherInvoice = await mockPost("/__mock/webhook", { invoice_id: b.invoice.id, status: "paid", tamper: "invoice_id" });
  check("B: unknown invoice id for the order is refused with 400", otherInvoice.http_status === 400, `${otherInvoice.http_status} ${otherInvoice.response_body}`);
  const bAfterTamper = driver("order", String(b.idOrder));
  check("B: order still awaiting after refused webhooks", bAfterTamper.current_state === bAfterTamper.awaiting_state);
  const amount = await mockPost("/__mock/webhook", { invoice_id: b.invoice.id, status: "paid", tamper: "amount" });
  const bAmount = driver("order", String(b.idOrder));
  check("B: wrong amount answers 200 and only adds a review note", amount.http_status === 200 && /amount_mismatch/.test(amount.response_body) && bAmount.current_state === bAmount.awaiting_state && noteTexts(bAmount).some((n) => n.startsWith("review:")),
    `${amount.http_status} ${amount.response_body} | ${noteTexts(bAmount).join(" | ")}`);
  const bRealPay = await mockPost("/__mock/pay", { invoice_id: b.invoice.id });
  const bAfterPay = driver("order", String(b.idOrder));
  check("B: after a review the order is not changed by later webhooks", bRealPay.delivery.http_status === 200 && bAfterPay.current_state === bAfterPay.awaiting_state, bRealPay.delivery.response_body);
  const bHtml = driver("render-payment-return", String(b.idOrder)).html;
  check("B: confirmation hook tells the customer the payment is being checked", /checking it/.test(bHtml), bHtml.slice(0, 300));

  // Raw requests to the webhook
  const anon = new Session(SHOP);
  const getHook = await anon.request("GET", "/module/payvify/webhook");
  check("webhook answers 405 to GET", getHook.status === 405, `${getHook.status} ${getHook.text.slice(0, 200)}`);
  const noSig = await anon.request("POST", "/module/payvify/webhook", { raw: "{}", headers: { "content-type": "application/json" } });
  check("webhook answers 401 without a signature", noSig.status === 401, `${noSig.status} ${noSig.text}`);
  const badJson = "{not json";
  const malformed = await anon.request("POST", "/module/payvify/webhook", { raw: badJson, headers: { "content-type": "application/json", "x-payvify-signature": sign(badJson) } });
  check("webhook answers 400 to a signed body that is not JSON", malformed.status === 400 && /Malformed JSON/.test(malformed.text), `${malformed.status} ${malformed.text}`);
  check("webhook sets no cookie and never redirects", !malformed.headers.get("set-cookie") && !malformed.location, malformed.headers.get("set-cookie"));
  const missingTs = JSON.stringify({ invoice_id: b.invoice.id, order_id: String(b.idOrder), status: "paid" });
  const noTs = await anon.request("POST", "/module/payvify/webhook", { raw: missingTs, headers: { "content-type": "application/json", "x-payvify-signature": sign(missingTs) } });
  check("webhook answers 400 when the timestamp is missing", noTs.status === 400, `${noTs.status} ${noTs.text}`);

  // ---- Order C: EUR, expiry, then a new invoice
  const c = await placeOrder(customer, { currencyId: ids.EUR, productId: 8 });
  const cDump = driver("order", String(c.idOrder));
  check("C: EUR cart is sent in EUR", c.invoice && c.invoice.amount_currency === "EUR" && Math.abs(c.invoice.requested_amount - Math.round(cDump.total_paid_tax_incl * 100) / 100) < 0.001 && cDump.currency === "EUR",
    c.invoice && `${c.invoice.amount_currency} ${c.invoice.requested_amount} vs ${cDump.total_paid_tax_incl} ${cDump.currency}`);
  const expired = await mockPost("/__mock/expire", { invoice_id: c.invoice.id, deliver: true });
  const cExpired = driver("order", String(c.idOrder));
  check("C: expired webhook answers 200 and adds the expiry note", expired.delivery.http_status === 200 && noteTexts(cExpired).some((n) => n.includes("Payvify invoice expired without payment")) && cExpired.current_state === cExpired.awaiting_state,
    `${expired.delivery.http_status} ${expired.delivery.response_body} | ${noteTexts(cExpired).join(" | ")}`);
  const expiredAgain = await mockPost("/__mock/webhook", { invoice_id: c.invoice.id, status: "expired" });
  check("C: a repeated expired webhook adds no second note", expiredAgain.http_status === 200 && noteTexts(driver("order", String(c.idOrder))).filter((n) => n.includes("expired without payment")).length === 1);
  const tokensC = driver("tokens", String(c.idOrder));
  const retry = await customer.request("GET", tokensC.pay_url);
  const invoicesAfterRetry = await mockInvoices();
  const newInvoice = invoicesAfterRetry[invoicesAfterRetry.length - 1];
  check("C: paying again after expiry creates a new invoice", retry.status === 302 && newInvoice.id !== c.invoice.id && newInvoice.order_id === String(c.idOrder) && retry.location.endsWith(newInvoice.id), `${retry.status} ${retry.location}`);
  const cPay = await mockPost("/__mock/pay", { invoice_id: newInvoice.id, network: "solana", currency: "EURC" });
  const cPaid = driver("order", String(c.idOrder));
  check("C: the new EUR invoice is applied when paid", cPay.delivery.http_status === 200 && cPaid.current_state === cPaid.paid_state, cPay.delivery.response_body);

  // ---- Order D: GBP converted to USD, paid without webhook, found by the cron URL
  const d = await placeOrder(customer, { currencyId: ids.GBP, productId: 19 });
  const dDump = driver("order", String(d.idOrder));
  const expectedUsd = Math.round(dDump.total_paid_tax_incl * usdPerGbp * 100) / 100;
  check("D: GBP order is converted to USD with the shop's rates", d.invoice && d.invoice.amount_currency === "USD" && Math.abs(d.invoice.requested_amount - expectedUsd) < 0.011 && dDump.currency === "GBP",
    d.invoice && `${d.invoice.requested_amount} vs expected ${expectedUsd} (${dDump.total_paid_tax_incl} GBP)`);
  check("D: rate and original amount stored and sent as metadata", d.invoice && d.invoice.metadata.order_currency === "GBP" && Math.abs(Number(dDump.invoices[0].rate) - usdPerGbp) < 1e-6,
    d.invoice && `${JSON.stringify(d.invoice.metadata)} rate ${dDump.invoices[0].rate}`);
  await mockPost("/__mock/pay", { invoice_id: d.invoice.id, deliver: false, network: "tron", currency: "USDT" });
  check("D: without a webhook the order still waits", driver("order", String(d.idOrder)).current_state === dDump.awaiting_state);
  const tokens = driver("tokens");
  const cronBad = await anon.request("GET", tokens.cron_url.replace(/token=[a-f0-9]+/, "token=nope"));
  check("cron URL with a wrong token answers 403", cronBad.status === 403, `${cronBad.status} ${cronBad.text}`);
  const cron = await anon.request("GET", tokens.cron_url);
  const cronJson = (() => { try { return JSON.parse(cron.text); } catch { return {}; } })();
  const dPaid = driver("order", String(d.idOrder));
  check("D: the cron URL finds the payment and marks the order paid", cron.status === 200 && cronJson.paid >= 1 && dPaid.current_state === dPaid.paid_state, `${cron.status} ${cron.text}`);
  check("D: transaction stored from the status check", dPaid.payments.some((p) => /^0x[a-f0-9]{64}$/.test(p.transaction_id)), JSON.stringify(dPaid.payments));

  // ---- Order E: webhook while the shop is in maintenance mode
  const e = await placeOrder(customer, { currencyId: ids.USD, productId: 6 });
  let ePay;
  driver("configure", { PS_SHOP_ENABLE: "0" });
  try {
    ePay = await mockPost("/__mock/pay", { invoice_id: e.invoice.id });
  } finally {
    driver("configure", { PS_SHOP_ENABLE: "1" });
  }
  const ePaid = driver("order", String(e.idOrder));
  check("E: webhooks work while the shop is in maintenance mode", ePay.delivery.http_status === 200 && ePaid.current_state === ePaid.paid_state, `${ePay.delivery.http_status} ${ePay.delivery.response_body.slice(0, 200)}`);

  // ---- Order F: order cancelled before the payment arrives
  const f = await placeOrder(customer, { currencyId: ids.USD, productId: 7 });
  const fDump = driver("order", String(f.idOrder));
  driver("set-state", String(f.idOrder), String(fDump.canceled_state));
  const fPay = await mockPost("/__mock/pay", { invoice_id: f.invoice.id });
  const fAfter = driver("order", String(f.idOrder));
  check("F: payment for a cancelled order answers 200, adds a review note, keeps the order cancelled",
    fPay.delivery.http_status === 200 && /order_not_awaiting/.test(fPay.delivery.response_body) && fAfter.current_state === fAfter.canceled_state && noteTexts(fAfter).some((n) => n.startsWith("review:")),
    `${fPay.delivery.response_body} | ${noteTexts(fAfter).join(" | ")}`);

  // ---- Order G: one fixed coin
  driver("configure", { PAYVIFY_COINS: "solana:USDC" });
  let g;
  try {
    g = await placeOrder(customer, { currencyId: ids.USD, productId: 8 });
  } finally {
    driver("configure", { PAYVIFY_COINS: "customer_choice" });
  }
  check("G: a fixed pair sends network and currency", g.invoice && g.invoice.network === "solana" && g.invoice.currency === "USDC", g.invoice && `${g.invoice.network} ${g.invoice.currency}`);

  // ---- Order I: the answer of the first request was lost; then an invoice with under two minutes left
  const i = await placeOrder(customer, { currencyId: ids.USD, productId: 7 });
  const tokensI = driver("tokens", String(i.idOrder));
  driver("forget-invoices", String(i.idOrder));
  const iAgain = await customer.request("GET", tokensI.pay_url);
  const iCreates = (await (await fetchWithRetry(MOCK + "/__mock/creates", { method: "GET" })).json()).filter((c) => c.order_id === String(i.idOrder));
  const iDump = driver("order", String(i.idOrder));
  check("I: a repeated request gets the same open invoice back with HTTP 200, stored once", iCreates.map((c) => c.status).join(",") === "201,200" && iAgain.status === 302 && iAgain.location === i.pay.location && iDump.invoices.length === 1 && iDump.invoices[0].invoice_id === i.invoice.id,
    `${JSON.stringify(iCreates)} ${iAgain.status} ${iAgain.location}`);
  check("I: the handed-back invoice is noted as already open, never as created twice",
    noteTexts(iDump).filter((n) => n.includes(" created for ")).length === 1 && noteTexts(iDump).filter((n) => n.includes("already open for this order, used again")).length === 1, noteTexts(iDump).join(" | "));
  driver("set-invoice-expiry", { invoice_id: i.invoice.id, seconds: 60 });
  await mockPost("/__mock/expires-in", { invoice_id: i.invoice.id, seconds: 60 });
  const iShort = await customer.request("GET", tokensI.pay_url);
  const iInvoices = (await mockInvoices()).filter((inv) => inv.order_id === String(i.idOrder));
  const iNewest = iInvoices.find((inv) => inv.id !== i.invoice.id);
  check("I: an invoice with under two minutes left is replaced, the request naming it", iInvoices.length === 2 && iNewest && iNewest.metadata.replaces_invoice === i.invoice.id && iShort.status === 302 && iShort.location === `${MOCK_FROM_SHOP}/pay/${iNewest.id}`,
    `${iShort.status} ${iShort.location} ${JSON.stringify(iInvoices.map((inv) => [inv.id, inv.metadata.replaces_invoice || null]))}`);

  // ---- Order H: Payvify refuses the invoice; customer picks another payment method
  driver("configure", { PAYVIFY_API_KEY: OTHER_KEY });
  let h;
  try {
    h = await placeOrder(customer, { currencyId: ids.USD, productId: 6, qty: 2 });
  } finally {
    driver("configure", { PAYVIFY_API_KEY: KEY });
  }
  check("H: when the invoice cannot be created the customer sees the error page", h.pay.status === 200 && /We could not start the crypto payment\. Please try again or choose another payment method\./.test(h.pay.text) && !h.invoice,
    `${h.pay.status} ${h.pay.text.slice(0, 200)}`);
  check("H: the error page offers Try again and Choose another payment method", /Try again/.test(h.pay.text) && /Choose another payment method/.test(h.pay.text));
  const logs = driver("logs").logs || [];
  check("H: the API error (status and error) is logged for the admin", logs.some((l) => /Could not create the Payvify invoice for order \d+ .*HTTP 401: Invalid API key/.test(l.message)), logs.map((l) => l.message).slice(-3).join(" | "));
  const switchUrl = (h.pay.text.match(/<form method="post" action="([^"]+)"/) || [])[1];
  const switched = switchUrl ? await customer.request("POST", switchUrl.replace(/&amp;/g, "&"), { form: { payvify_switch: 1 } }) : { status: 0 };
  const hAfter = driver("order", String(h.idOrder));
  const restored = driver("finalize-cart", { id_customer: 2, id_carrier: 2 });
  check("H: choosing another payment method cancels the order and gives the cart back", switched.status === 302 && /\/order/.test(switched.location || "") && hAfter.current_state === hAfter.canceled_state && restored.products === 1,
    `${switched.status} ${switched.location} state ${hAfter.current_state} products ${restored.products}`);

  // ---- Back office: settings page
  const admin = new Session(SHOP);
  const adminLogin = await admin.request("POST", `/${ADMIN_DIR}/index.php?rand=1&controller=AdminLogin`, { form: { ajax: 1, controller: "AdminLogin", submitLogin: 1, email: ADMIN_EMAIL, passwd: ADMIN_PASSWORD, redirect: "", stay_logged_in: 0 } });
  check("admin logs in", adminLogin.status === 200 && /"hasErrors":false/.test(adminLogin.text), adminLogin.text.slice(0, 200));
  const configUrl = `/${ADMIN_DIR}/index.php?controller=AdminModules&configure=payvify&token=${tokens.admin_modules}`;
  const page = await admin.follow(configUrl);
  check("settings page renders with the webhook and cron addresses", page.status === 200 && page.text.includes("Payvify crypto payments") && page.text.includes(tokens.webhook_url) && page.text.includes("Status check address"),
    `${page.status} ${page.text.slice(0, 200)}`);
  check("settings page never prints the API key or the webhook secret", !page.text.includes(KEY) && !page.text.includes(SECRET));
  check("settings page lists the 22 pairs and the customer-choice default", (page.text.match(/value="(base|polygon|arbitrum|bsc|solana|bitcoin|litecoin|dogecoin|tron):[A-Z]+"/g) || []).length === 22 && page.text.includes("Customer chooses on the Payvify payment page"));
  const form = {
    PAYVIFY_ENABLED: 1, PAYVIFY_TITLE_1: "Pay with crypto (Payvify)", PAYVIFY_DESCRIPTION_1: "Pay with USDC and more.", PAYVIFY_API_KEY: "", PAYVIFY_WEBHOOK_SECRET: "",
    PAYVIFY_API_BASE: MOCK_FROM_SHOP + "/", PAYVIFY_COINS: "customer_choice", PAYVIFY_DEBUG: 1, submitPayvifySettings: 1,
  };
  const badKey = await admin.request("POST", configUrl, { form: { ...form, PAYVIFY_API_KEY: "pvf_live_short" } });
  check("saving an API key in the wrong format is refused with a clear message", /The API key must start with pvf_live_/.test(badKey.text) && driver("config-values", ["PAYVIFY_API_KEY"]).PAYVIFY_API_KEY === KEY);
  const badUrl = await admin.request("POST", configUrl, { form: { ...form, PAYVIFY_API_BASE: "http://payvify.io" } });
  check("saving a non-https Payvify URL is refused", /must be an https address/.test(badUrl.text));
  const saved = await admin.request("POST", configUrl, { form });
  const values = driver("config-values", ["PAYVIFY_API_KEY", "PAYVIFY_WEBHOOK_SECRET", "PAYVIFY_API_BASE"]);
  check("saving with empty secret fields keeps the saved key and secret, trims the trailing slash", /Settings saved/.test(saved.text) && values.PAYVIFY_API_KEY === KEY && values.PAYVIFY_WEBHOOK_SECRET === SECRET && values.PAYVIFY_API_BASE === MOCK_FROM_SHOP,
    JSON.stringify({ saved: /Settings saved/.test(saved.text), base: values.PAYVIFY_API_BASE }));
  const noToken = await admin.request("POST", `/${ADMIN_DIR}/index.php?controller=AdminModules&configure=payvify`, { form });
  check("a settings post without the admin token is not saved", !/Settings saved/.test(noToken.text), `status ${noToken.status}`);
  const tested = await admin.request("POST", configUrl, { form: { submitPayvifyTestConnection: 1 } });
  check("Test connection button reports a working key", /Connection works: Payvify accepted the API key/.test(tested.text));
  // Leave the shop as a fresh install would be, so the run can be repeated.
  const restoreForm = { ...form, PAYVIFY_TITLE_1: "Pay with crypto", PAYVIFY_DESCRIPTION_1: "Pay with USDC, USDT, Bitcoin, Ethereum, Solana and more. You choose the coin on the next page; the payment goes straight to the merchant's wallet." };
  await admin.request("POST", configUrl, { form: restoreForm });

  // ---- Back office: order page panel
  const panel = driver("render-admin-order", String(a.idOrder), "--admin").html;
  check("order page panel shows the invoice, Paid and the explorer link", panel.includes(a.invoice.id) && panel.includes("Paid") && panel.includes(`https://basescan.org/tx/${paidA.invoice.tx_hash}`), panel.slice(0, 400));
  const panelB = driver("render-admin-order", String(b.idOrder), "--admin").html;
  check("order page panel flags a payment that needs review", /needs your review/i.test(panelB), panelB.slice(0, 400));

  // ---- Logs never contain secrets
  const allLogs = JSON.stringify(driver("logs"));
  check("PrestaShop logs never contain the API key or the webhook secret", !allLogs.includes(KEY) && !allLogs.includes(SECRET) && !allLogs.includes(OTHER_KEY));
}

// ---------------------------------------------------------------- main
async function main() {
  if (flag("--down")) {
    down();
    return;
  }
  if (flag("--up")) {
    await up();
    if (!flag("--run")) return;
  }
  const mock = spawn(process.execPath, [join(ROOT, "scripts", "plugin-mock-api", "server.mjs"), "--port", String(MOCK_PORT), "--key", KEY, "--secret", SECRET, "--public-url", MOCK_FROM_SHOP], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((ok, bad) => {
    const t = setTimeout(() => bad(new Error("mock API did not start")), 10000);
    mock.stdout.on("data", (d) => {
      if (String(d).includes("payvify mock api")) {
        clearTimeout(t);
        ok();
      }
    });
  });
  try {
    await scenario();
  } catch (e) {
    check("scenario ran to the end", false, e && e.stack ? e.stack : String(e));
  } finally {
    mock.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\nprestashop e2e: ${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
