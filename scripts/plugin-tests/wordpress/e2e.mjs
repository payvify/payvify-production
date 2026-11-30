#!/usr/bin/env node
// Real-platform test of the WordPress plugins: WordPress + WooCommerce + Easy
// Digital Downloads in Docker, talking to the mock Payvify API
// (scripts/plugin-mock-api/server.mjs) on the host. Nothing here touches the
// Payvify database or payvify.io; every key and secret is random test data.
//
//   node scripts/plugin-tests/wordpress/e2e.mjs [--keep] [--zips]
//
//   --keep   leave the containers running afterwards (http://localhost:8081, admin / admin-pass-123)
//   --zips   install the published zips from public/downloads (run build-plugins first);
//            by default the zips are built from plugins/*/package inside the container
//
// Docker names use the prefix pv-wp-, the site is published on port 8081 and
// the mock listens on port 4101. The database image is mariadb:11 unless
// PV_WP_DB_IMAGE is set; if it cannot start, mysql:8.4 is used instead.
import { spawn, spawnSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import nodeHttp from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url)).replace(/[\\/]$/, "");
const DOCKER = process.env.DOCKER_BIN || (process.platform === "win32" ? "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe" : "docker");
const KEEP = process.argv.includes("--keep");
const USE_PUBLISHED_ZIPS = process.argv.includes("--zips");

const NET = "pv-wp-net";
const DB = "pv-wp-db";
const WEB = "pv-wp-web";
const CLI = "pv-wp-cli";
const VOL_HTML = "pv-wp-html";
const VOL_DB = "pv-wp-dbdata";
const WEB_PORT = 8081;
const MOCK_PORT = 4101;
const SITE = `http://localhost:${WEB_PORT}`;
const MOCK = `http://127.0.0.1:${MOCK_PORT}`;
const MOCK_PUBLIC = `http://host.docker.internal:${MOCK_PORT}`;
const KEY = "pvf_live_" + randomBytes(24).toString("hex");
const SECRET = "whsec_" + randomBytes(24).toString("hex");
const DB_ENV = ["-e", "MYSQL_ROOT_PASSWORD=pvroot", "-e", "MYSQL_DATABASE=wordpress", "-e", "MYSQL_USER=wp", "-e", "MYSQL_PASSWORD=wp"];
const WP_ENV = [
  "-e", `WORDPRESS_DB_HOST=${DB}`, "-e", "WORDPRESS_DB_USER=wp", "-e", "WORDPRESS_DB_PASSWORD=wp", "-e", "WORDPRESS_DB_NAME=wordpress",
  // WP-Cron runs only when the test asks for it, so the polling check is deterministic.
  "-e", "WORDPRESS_CONFIG_EXTRA=define( 'DISABLE_WP_CRON', true );",
];

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${!ok && detail ? `\n         ${String(detail).slice(0, 600)}` : ""}`);
}

function rawDocker(args, input) {
  const res = spawnSync(DOCKER, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, input, env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
  if (res.error) throw new Error(`docker could not run: ${res.error.message}`);
  return res;
}

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const DAEMON_TROUBLE = /500 Internal Server Error|Cannot connect to the Docker daemon|error during connect|is not running|unexpected EOF|No such container: pv-wp-cli|cannot allocate memory|No such exec instance/i;
let containersStarted = false;
// Set when Docker restarted during a run: that run's results are thrown away
// and the whole scenario starts again on fresh containers.
let interrupted = false;

// The Docker VM on a shared machine can restart under memory pressure, which
// stops every container. State lives in volumes, so restart ours and retry.
function ensureRunning() {
  for (const name of [DB, WEB, CLI]) {
    const state = rawDocker(["inspect", "-f", "{{.State.Running}}", name]).stdout.trim();
    if (state !== "true") rawDocker(["start", name]);
  }
  for (let i = 0; i < 60; i++) {
    const ping = rawDocker(["exec", DB, "sh", "-c", "mariadb-admin ping -h127.0.0.1 -uwp -pwp --silent 2>/dev/null || mysqladmin ping -h127.0.0.1 -uwp -pwp --silent"]);
    if (ping.status === 0) return;
    sleepSync(2000);
  }
}

function docker(args, { allowFail = false, input } = {}) {
  let res = rawDocker(args, input);
  for (let attempt = 0; attempt < 4 && res.status !== 0 && DAEMON_TROUBLE.test(`${res.stderr}${res.stdout}`); attempt++) {
    interrupted = true;
    console.log(`  note: Docker was interrupted (${`${res.stderr}`.trim().split("\n")[0].slice(0, 120)}); waiting and retrying`);
    sleepSync(5000);
    if (containersStarted) {
      try {
        ensureRunning();
      } catch {
        /* the daemon is still coming back */
      }
    }
    res = rawDocker(args, input);
  }
  if (res.status !== 0 && !allowFail) throw new Error(`docker ${args.slice(0, 4).join(" ")} failed (${res.status}): ${res.stderr || res.stdout}`);
  return res;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function wp(...args) {
  return docker(["exec", CLI, "wp", ...args]);
}

function cmd(name, input = {}) {
  const res = docker(["exec", CLI, "wp", "eval-file", "/repo/scripts/plugin-tests/wordpress/e2e/cmd.php", name, JSON.stringify(input)], { allowFail: true });
  const line = `${res.stdout}`.split("\n").find((l) => l.startsWith("PVJSON:"));
  if (!line) throw new Error(`cmd ${name} gave no result (exit ${res.status}): ${res.stdout}\n${res.stderr}`);
  return JSON.parse(line.slice(7));
}

// One fresh connection per request (agent: false): pooled keep-alive sockets
// race with the servers' idle timeouts between the slow wp-cli steps.
function rawRequest(url, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const data = body === undefined || body === null ? null : Buffer.from(body);
    const req = nodeHttp.request(
      {
        host: target.hostname,
        port: target.port || 80,
        path: target.pathname + target.search,
        method,
        agent: false,
        headers: { ...headers, ...(data ? { "Content-Length": data.length } : {}) },
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") }));
      }
    );
    req.setTimeout(60000, () => req.destroy(new Error(`timeout ${method} ${url}`)));
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

async function mockGet(path) {
  return JSON.parse((await rawRequest(MOCK + path)).text);
}
async function mockPost(path, body) {
  return JSON.parse((await rawRequest(MOCK + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).text);
}
async function invoiceFor(orderId) {
  const all = await mockGet("/__mock/invoices");
  return all.filter((i) => i.order_id === String(orderId));
}

class Jar {
  constructor() { this.cookies = new Map(); }
  header() { return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "); }
  take(res) {
    const raw = res.headers["set-cookie"];
    for (const c of Array.isArray(raw) ? raw : raw ? [raw] : []) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      if (i > 0) this.cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
  }
}

async function http(url, { jar, method = "GET", headers = {}, body, redirect = "follow" } = {}) {
  let current = url;
  for (let hop = 0; hop < 6; hop++) {
    let res;
    for (let attempt = 0; ; attempt++) {
      try {
        res = await rawRequest(current, { method, headers: { ...headers, ...(jar && jar.cookies.size ? { Cookie: jar.header() } : {}) }, body });
        break;
      } catch (e) {
        if (attempt >= 3 || !containersStarted) throw e;
        interrupted = true;
        console.log(`  note: ${current} did not answer (${e.code || e.message}); restarting containers and retrying`);
        await wait(5000);
        try {
          ensureRunning();
        } catch {
          /* the daemon is still coming back */
        }
      }
    }
    if (jar) jar.take(res);
    const location = res.headers.location || null;
    if (redirect === "follow" && res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, current).toString();
      method = "GET";
      body = undefined;
      continue;
    }
    let json = null;
    try { json = JSON.parse(res.text); } catch { /* not JSON */ }
    return { status: res.status, headers: res.headers, location, text: res.text, json, url: current };
  }
  throw new Error(`too many redirects from ${url}`);
}

function signedBody(fields) {
  const raw = JSON.stringify({ event: `invoice.${fields.status}`, merchant_id: "mrc_e2e", timestamp: new Date().toISOString(), ...fields });
  return { raw, signature: "sha256=" + createHmac("sha256", SECRET).update(raw).digest("hex") };
}

/* ------------------------------------------------------------------------- */

let mock;
const MOCK_LOG = join(tmpdir(), "payvify-wp-e2e-mock.log");
function startMock() {
  mock = spawn(process.execPath, [`${ROOT}/scripts/plugin-mock-api/server.mjs`, "--port", String(MOCK_PORT), "--key", KEY, "--secret", SECRET, "--public-url", MOCK_PUBLIC], { stdio: ["ignore", "pipe", "pipe"] });
  const log = createWriteStream(MOCK_LOG);
  mock.stdout.pipe(log);
  mock.stderr.pipe(log);
  mock.on("exit", (code, signal) => {
    if (signal !== "SIGTERM") console.log(`  note: the mock API stopped (code ${code}, signal ${signal}); see ${MOCK_LOG}`);
  });
}

function removeAll() {
  docker(["rm", "-f", CLI, WEB, DB], { allowFail: true });
  docker(["volume", "rm", "-f", VOL_HTML, VOL_DB], { allowFail: true });
  docker(["network", "rm", NET], { allowFail: true });
}

async function startDatabase(image) {
  docker(["rm", "-f", DB], { allowFail: true });
  docker(["volume", "rm", "-f", VOL_DB], { allowFail: true });
  docker(["volume", "create", VOL_DB]);
  const started = docker(["run", "-d", "--name", DB, "--network", NET, ...DB_ENV, "-v", `${VOL_DB}:/var/lib/mysql`, image, "--innodb-buffer-pool-size=64M", "--performance-schema=OFF"], { allowFail: true });
  if (started.status !== 0) return false;
  for (let i = 0; i < 90; i++) {
    const state = docker(["inspect", "-f", "{{.State.Running}}", DB], { allowFail: true }).stdout.trim();
    if (state !== "true") return false;
    const ping = docker(["exec", DB, "sh", "-c", "mariadb-admin ping -h127.0.0.1 -uwp -pwp --silent 2>/dev/null || mysqladmin ping -h127.0.0.1 -uwp -pwp --silent"], { allowFail: true });
    if (ping.status === 0) return true;
    await wait(2000);
  }
  return false;
}

async function setupDocker() {
  removeAll();
  docker(["network", "create", NET]);
  docker(["volume", "create", VOL_HTML]);
  const preferred = process.env.PV_WP_DB_IMAGE || "mariadb:11";
  let dbImage = preferred;
  if (!(await startDatabase(preferred))) {
    console.log(`  note: ${preferred} did not start (${docker(["logs", "--tail", "3", DB], { allowFail: true }).stderr.trim().split("\n").pop()}); using mysql:8.4`);
    dbImage = "mysql:8.4";
    if (!(await startDatabase(dbImage))) throw new Error("no database image could start");
  }
  docker(["run", "-d", "--name", WEB, "--network", NET, "-p", `${WEB_PORT}:80`, "--add-host=host.docker.internal:host-gateway", ...WP_ENV, "-v", `${VOL_HTML}:/var/www/html`, "wordpress:php8.3-apache"]);
  docker(["run", "-d", "--name", CLI, "--network", NET, "--user", "33:33", "-e", "HOME=/tmp", "--add-host=host.docker.internal:host-gateway", ...WP_ENV, "-v", `${VOL_HTML}:/var/www/html`, "-v", `${ROOT}:/repo:ro`, "--entrypoint", "tail", "wordpress:cli-php8.3", "-f", "/dev/null"]);
  containersStarted = true;
  // The Apache container copies WordPress into the volume on its first start.
  for (let i = 0; i < 60; i++) {
    if (docker(["exec", CLI, "test", "-f", "/var/www/html/wp-config.php"], { allowFail: true }).status === 0) break;
    await wait(1000);
  }
  return dbImage;
}

function buildZipInContainer(slug, zipName) {
  const php = `$src='/repo/plugins/${slug}/package';$z=new ZipArchive();$z->open('/tmp/${zipName}',ZipArchive::CREATE|ZipArchive::OVERWRITE);$it=new RecursiveIteratorIterator(new RecursiveDirectoryIterator($src,FilesystemIterator::SKIP_DOTS));foreach($it as $f){$z->addFile($f->getPathname(),substr($f->getPathname(),strlen($src)+1));}$z->close();echo '/tmp/${zipName}';`;
  return docker(["exec", CLI, "php", "-r", php]).stdout.trim();
}

async function installSite() {
  wp("core", "install", `--url=${SITE}`, "--title=Payvify Test Shop", "--admin_user=admin", "--admin_password=admin-pass-123", "--admin_email=admin@example.com", "--skip-email");
  wp("plugin", "install", "woocommerce", "easy-digital-downloads", "--activate");
  const zips = USE_PUBLISHED_ZIPS
    ? ["/repo/public/downloads/payvify-woocommerce.zip", "/repo/public/downloads/payvify-easy-digital-downloads.zip"]
    : [buildZipInContainer("woocommerce", "payvify-woocommerce.zip"), buildZipInContainer("easy-digital-downloads", "payvify-easy-digital-downloads.zip")];
  for (const zip of zips) wp("plugin", "install", zip, "--force", "--activate");
  const list = wp("plugin", "list", "--fields=name,status,version", "--format=json").stdout;
  return JSON.parse(list);
}

// A merchant opens wp-admin after installing plugins; some tables (for
// example the Easy Digital Downloads sessions table) are created on admin_init.
async function adminVisit() {
  const jar = new Jar();
  await http(`${SITE}/wp-login.php`, { jar });
  jar.cookies.set("wordpress_test_cookie", "WP%20Cookie%20check");
  const form = new URLSearchParams({ log: "admin", pwd: "admin-pass-123", "wp-submit": "Log In", redirect_to: `${SITE}/wp-admin/`, testcookie: "1" });
  const login = await http(`${SITE}/wp-login.php`, { jar, method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form.toString(), redirect: "manual" });
  const admin = await http(`${SITE}/wp-admin/`, { jar });
  return { login: login.status, admin: admin.status, url: admin.url, jar };
}

const FORM = { "Content-Type": "application/x-www-form-urlencoded" };

async function adminChecks(jar) {
  console.log("Admin screens");
  const wcUrl = `${SITE}/wp-admin/admin.php?page=wc-settings&tab=checkout&section=payvify_crypto`;
  const wcPage = await http(wcUrl, { jar });
  check("WooCommerce settings page shows the Payvify form, webhook URL and Test connection", wcPage.status === 200 && wcPage.text.includes('id="payvify-test-connection"') && wcPage.text.includes("?wc-api=wc_payvify_gateway") && wcPage.text.includes("woocommerce_payvify_crypto_coins"), `HTTP ${wcPage.status}`);
  check("WooCommerce settings page never prints the saved key or secret", !wcPage.text.includes(KEY) && !wcPage.text.includes(SECRET) && wcPage.text.includes("Saved. Leave empty to keep it"));
  const wcNonce = (wcPage.text.match(/id="payvify-test-connection" data-nonce="([^"]+)"/) || [])[1] || "";
  const ajax = await http(`${SITE}/wp-admin/admin-ajax.php`, { jar, method: "POST", headers: FORM, body: new URLSearchParams({ action: "payvify_wc_test_connection", nonce: wcNonce, api_key: "", api_base_url: "" }).toString() });
  check("WooCommerce Test connection (admin-ajax) answers Connected", ajax.json?.success === true && String(ajax.json?.data?.message).startsWith("Connected."), ajax.text.slice(0, 200));
  const forged = await http(`${SITE}/wp-admin/admin-ajax.php`, { jar, method: "POST", headers: FORM, body: new URLSearchParams({ action: "payvify_wc_test_connection", nonce: "forged" }).toString() });
  check("WooCommerce Test connection refuses a forged nonce", forged.status === 403 && forged.json?.success === false, `HTTP ${forged.status}`);
  const anonymous = await http(`${SITE}/wp-admin/admin-ajax.php`, { method: "POST", headers: FORM, body: new URLSearchParams({ action: "payvify_wc_test_connection", nonce: wcNonce }).toString() });
  check("WooCommerce Test connection is not available to visitors", anonymous.status === 400 || anonymous.status === 403, `HTTP ${anonymous.status} ${anonymous.text.slice(0, 80)}`);

  const formNonce = (wcPage.text.match(/name="_wpnonce" value="([^"]+)"/) || [])[1] || "";
  const prefix = "woocommerce_payvify_crypto_";
  const fields = new URLSearchParams({
    _wpnonce: formNonce,
    _wp_http_referer: "/wp-admin/admin.php?page=wc-settings&tab=checkout&section=payvify_crypto",
    [`${prefix}enabled`]: "1",
    [`${prefix}title`]: "Pay with crypto",
    [`${prefix}description`]: "Pay with crypto.",
    [`${prefix}api_key`]: "pvf_live_not-a-real-key",
    [`${prefix}webhook_secret`]: "",
    [`${prefix}coins`]: "any",
    [`${prefix}api_base_url`]: MOCK_PUBLIC,
    [`${prefix}debug`]: "1",
    save: "Save changes",
  });
  const saved = await http(wcUrl, { jar, method: "POST", headers: FORM, body: fields.toString() });
  const settings = JSON.parse(wp("option", "get", "woocommerce_payvify_crypto_settings", "--format=json").stdout);
  check("WooCommerce: saving an invalid API key shows the error and keeps the saved key and secret", saved.text.includes("The API key was not saved") && settings.api_key === KEY && settings.webhook_secret === SECRET && settings.enabled === "yes", `HTTP ${saved.status}`);

  const eddPage = await http(`${SITE}/wp-admin/edit.php?post_type=download&page=edd-settings&tab=gateways&section=payvify`, { jar });
  check("EDD settings section shows the Payvify settings, webhook URL and Test connection", eddPage.status === 200 && eddPage.text.includes('id="payvify-test-connection"') && eddPage.text.includes("edd-listener=payvify") && eddPage.text.includes("Payvify is turned on in Active Gateways."), `HTTP ${eddPage.status}`);
  check("EDD settings section never prints the saved key or secret", !eddPage.text.includes(KEY) && !eddPage.text.includes(SECRET) && eddPage.text.includes("Saved. Leave empty to keep it"));
  const eddNonce = (eddPage.text.match(/id="payvify-test-connection" data-nonce="([^"]+)"/) || [])[1] || "";
  const eddAjax = await http(`${SITE}/wp-admin/admin-ajax.php`, { jar, method: "POST", headers: FORM, body: new URLSearchParams({ action: "payvify_edd_test_connection", nonce: eddNonce, api_key: "", api_base_url: "" }).toString() });
  check("EDD Test connection (admin-ajax) answers Connected", eddAjax.json?.success === true && String(eddAjax.json?.data?.message).startsWith("Connected."), eddAjax.text.slice(0, 200));
}

/* ------------------------------------------------------------------------- */

async function wooScenario(setup) {
  console.log("WooCommerce");
  const blocks = cmd("wc-blocks");
  check("WooCommerce: payment method type registered with the Cart and Checkout blocks registry", blocks.registered && blocks.active, JSON.stringify(blocks));
  check("WooCommerce: compatibility declared for HPOS (custom_order_tables)", blocks.compatible.custom_order_tables, JSON.stringify(blocks.compatible));
  check("WooCommerce: compatibility declared for cart_checkout_blocks", blocks.compatible.cart_checkout_blocks, JSON.stringify(blocks.compatible));
  check("WooCommerce: status check scheduled in WP-Cron every 10 minutes", blocks.cron_next && blocks.cron_schedule === "payvify_wc_ten_minutes", JSON.stringify(blocks));
  check("WooCommerce: webhook URL keeps the 1.x endpoint name", blocks.webhook_url === `${SITE}/?wc-api=wc_payvify_gateway`, blocks.webhook_url);
  check("WooCommerce: the checkout page uses the Checkout block", setup.checkout_is_block, JSON.stringify(setup));

  // Block checkout over HTTP, like a browser: add to cart, open the checkout, place the order through the Store API.
  const jar = new Jar();
  await http(`${SITE}/?add-to-cart=${setup.product_id}`, { jar, redirect: "manual" });
  const page = await http(setup.checkout_url, { jar });
  check("WooCommerce: block checkout page source contains the payvify-blocks script handle", page.status === 200 && page.text.includes("payvify-blocks-js-after") && page.text.includes("registerPaymentMethod"), `HTTP ${page.status} ${page.url}`);
  const cart = await http(`${SITE}/?rest_route=/wc/store/v1/cart`, { jar });
  const nonce = cart.headers.nonce || "";
  const billing = { first_name: "Test", last_name: "Buyer", company: "", address_1: "1 Test Street", address_2: "", city: "Berlin", state: "", postcode: "10115", country: "DE", email: "buyer@example.com", phone: "" };
  const placed = await http(`${SITE}/?rest_route=/wc/store/v1/checkout`, {
    jar,
    method: "POST",
    headers: { "Content-Type": "application/json", Nonce: nonce },
    body: JSON.stringify({ billing_address: billing, shipping_address: { ...billing, email: undefined }, payment_method: "payvify_crypto", payment_data: [] }),
  });
  const redirectUrl = placed.json?.payment_result?.redirect_url || "";
  check("WooCommerce: Store API checkout (blocks) redirects to the Payvify payment page", placed.status === 200 && placed.json?.payment_result?.payment_status === "success" && redirectUrl.startsWith(`${MOCK_PUBLIC}/pay/inv_`), `HTTP ${placed.status} ${placed.text.slice(0, 400)}`);
  const orderId = placed.json?.order_id;

  const [inv] = await invoiceFor(orderId);
  check("WooCommerce: invoice created with the order total, USD and the order id", inv && inv.requested_amount === 25 && inv.base_amount === 25 && inv.amount_currency === "USD", JSON.stringify(inv));
  check("WooCommerce: invoice carries the webhook, return URL and metadata", inv && inv.callback_url === `${SITE}/?wc-api=wc_payvify_gateway` && inv.success_url.includes("order-received") && inv.metadata.platform === "woocommerce" && inv.metadata.plugin_version === "2.0.0" && inv.description === `Order #${orderId} at Payvify Test Shop`, JSON.stringify(inv));
  check("WooCommerce: customer chooses the coin (no network or currency sent)", inv && inv.network_filter === null && inv.currency_filter === null, JSON.stringify(inv));
  if (!inv) return;

  const paid = await mockPost("/__mock/pay", { invoice_id: inv.id, network: "base", currency: "USDC" });
  check("WooCommerce: signed paid webhook answered 200", paid.delivery?.http_status === 200 && paid.delivery.response_body.includes("Order marked paid"), JSON.stringify(paid.delivery));
  let order = cmd("wc-order", { order_id: orderId });
  check("WooCommerce: order marked paid with the transaction hash", ["processing", "completed"].includes(order.status) && order.transaction_id === paid.invoice.tx_hash, JSON.stringify({ status: order.status, tx: order.transaction_id }));
  check("WooCommerce: order note names the coin, network and transaction", order.notes.some((n) => n === `Payvify payment confirmed: ${paid.invoice.pay_amount} USDC on Base. Transaction: ${paid.invoice.tx_hash}`), order.notes.join(" | "));
  const notes = order.notes.length;
  const again = await mockPost("/__mock/webhook", { invoice_id: inv.id, status: "paid" });
  order = cmd("wc-order", { order_id: orderId });
  check("WooCommerce: a second paid webhook is a no-op", again.http_status === 200 && again.response_body.includes("Payment already recorded") && order.notes.length === notes, `${again.http_status} ${again.response_body}`);

  // Tampered webhooks on a fresh order created and paid through the classic gateway call.
  const o2 = cmd("wc-create-order", { product_id: setup.product_id });
  const pay2 = cmd("wc-pay", { order_id: o2.id });
  check("WooCommerce: process_payment returns the payment page", pay2.result.result === "success" && pay2.result.redirect.startsWith(`${MOCK_PUBLIC}/pay/inv_`), JSON.stringify(pay2.result));
  const [inv2] = await invoiceFor(o2.id);
  for (const [tamper, code] of [["signature", 401], ["stale_timestamp", 400], ["invoice_id", 400]]) {
    const r = await mockPost("/__mock/webhook", { invoice_id: inv2.id, status: "paid", tamper });
    check(`WooCommerce: tampered webhook (${tamper}) refused with ${code}`, r.http_status === code, `${r.http_status} ${r.response_body}`);
  }
  const amount = await mockPost("/__mock/webhook", { invoice_id: inv2.id, status: "paid", tamper: "amount" });
  order = cmd("wc-order", { order_id: o2.id });
  check("WooCommerce: wrong amount only adds a review note", amount.http_status === 200 && order.status === "pending" && order.notes.some((n) => n.includes("needs manual review")), `${amount.http_status} ${order.status} ${order.notes.join(" | ")}`);

  const pay2b = cmd("wc-pay", { order_id: o2.id });
  check("WooCommerce: paying again reuses the open invoice", pay2b.result.redirect === pay2.result.redirect && (await invoiceFor(o2.id)).length === 1, JSON.stringify(pay2b.result));
  const expired = await mockPost("/__mock/expire", { invoice_id: inv2.id, deliver: true });
  order = cmd("wc-order", { order_id: o2.id });
  check("WooCommerce: expired webhook adds the note and leaves the order awaiting payment", expired.delivery?.http_status === 200 && order.status === "pending" && order.notes.some((n) => n.startsWith("Payvify invoice expired without payment")), JSON.stringify(expired.delivery));
  const pay2c = cmd("wc-pay", { order_id: o2.id });
  check("WooCommerce: after expiry a new invoice is created", pay2c.result.redirect !== pay2.result.redirect && (await invoiceFor(o2.id)).length === 2, JSON.stringify(pay2c.result));

  // Webhook blocked: the cron check finds the payment.
  const o3 = cmd("wc-create-order", { product_id: setup.product_id });
  cmd("wc-pay", { order_id: o3.id });
  const [inv3] = await invoiceFor(o3.id);
  await mockPost("/__mock/pay", { invoice_id: inv3.id, network: "solana", currency: "USDC", deliver: false });
  check("WooCommerce: without a webhook the order is still pending", cmd("wc-order", { order_id: o3.id }).status === "pending");
  wp("cron", "event", "run", "payvify_wc_poll_invoices");
  order = cmd("wc-order", { order_id: o3.id });
  check("WooCommerce: WP-Cron status check marks the order paid", ["processing", "completed"].includes(order.status), JSON.stringify({ status: order.status, notes: order.notes }));

  // Webhook blocked: the customer returns to the order received page.
  const o4 = cmd("wc-create-order", { product_id: setup.product_id });
  cmd("wc-pay", { order_id: o4.id });
  const [inv4] = await invoiceFor(o4.id);
  await mockPost("/__mock/pay", { invoice_id: inv4.id, network: "tron", currency: "USDT", deliver: false });
  const received = await http(o4.received_url);
  order = cmd("wc-order", { order_id: o4.id });
  check("WooCommerce: return-page check marks the order paid", received.status === 200 && ["processing", "completed"].includes(order.status), `HTTP ${received.status} ${order.status}`);

  // The answer of the first request was lost: the same request again gets the same invoice back (200).
  const o6 = cmd("wc-create-order", { product_id: setup.product_id });
  const p6 = cmd("wc-pay", { order_id: o6.id });
  cmd("wc-forget-invoice", { order_id: o6.id });
  const p6b = cmd("wc-pay", { order_id: o6.id });
  const creates6 = (await mockGet("/__mock/creates")).filter((c) => c.order_id === String(o6.id));
  order = cmd("wc-order", { order_id: o6.id });
  check("WooCommerce: a repeated request gets the same open invoice back with HTTP 200", creates6.map((c) => c.status).join(",") === "201,200" && p6b.result.redirect === p6.result.redirect && (await invoiceFor(o6.id)).length === 1, JSON.stringify({ creates6, a: p6.result, b: p6b.result }));
  check("WooCommerce: a handed-back invoice gets an \"already open\" note, never a second \"created\" note", order.notes.filter((n) => n.includes(" created for ")).length === 1 && order.notes.filter((n) => n.includes("was already open for this order and is used again")).length === 1, order.notes.join(" | "));

  // Less than two minutes left: a new invoice with a full payment window, naming the one it replaces.
  const [inv6] = await invoiceFor(o6.id);
  await mockPost("/__mock/expires-in", { invoice_id: inv6.id, seconds: 60 });
  const p6c = cmd("wc-pay", { order_id: o6.id });
  const invs6 = await invoiceFor(o6.id);
  const newest6 = invs6.find((i) => i.id !== inv6.id);
  check("WooCommerce: an invoice with under two minutes left is replaced, the request naming it", invs6.length === 2 && newest6 && newest6.metadata.replaces_invoice === inv6.id && p6c.result.redirect === `${MOCK_PUBLIC}/pay/${newest6.id}` && Date.parse(newest6.expires_at) - Date.now() > 25 * 60_000, JSON.stringify({ invs6, p6c: p6c.result }));

  // WooCommerce's Hold stock cleanup: an order whose invoice can still be paid is kept; one whose
  // invoice expired is cancelled, and a payment that still arrives completes it again.
  const o7 = cmd("wc-create-order", { product_id: setup.product_id });
  cmd("wc-pay", { order_id: o7.id });
  const o8 = cmd("wc-create-order", { product_id: setup.product_id });
  cmd("wc-pay", { order_id: o8.id });
  const [inv8] = await invoiceFor(o8.id);
  await mockPost("/__mock/expire", { invoice_id: inv8.id, deliver: true });
  const cleaned = cmd("wc-run-cleanup", { order_ids: [o7.id, o8.id] });
  check("WooCommerce: the Hold stock cleanup keeps an order whose Payvify invoice is open", cleaned[o7.id].status === "pending", JSON.stringify(cleaned[o7.id]));
  check("WooCommerce: the Hold stock cleanup cancels an order whose invoice expired, and marks it", cleaned[o8.id].status === "cancelled" && Number(cleaned[o8.id].meta._payvify_auto_cancelled) > 0 && cleaned[o8.id].notes.some((n) => n.includes("Unpaid order cancelled")), JSON.stringify(cleaned[o8.id]));
  const late = await mockPost("/__mock/pay", { invoice_id: inv8.id, network: "solana", currency: "USDC" });
  order = cmd("wc-order", { order_id: o8.id });
  check("WooCommerce: a payment after WooCommerce cancelled the order as unpaid completes it again, with a stock note", late.delivery?.http_status === 200 && ["processing", "completed"].includes(order.status) && order.transaction_id === late.invoice.tx_hash && order.notes.some((n) => n.includes("cancelled automatically by WooCommerce")), JSON.stringify({ delivery: late.delivery, status: order.status, notes: order.notes }));

  // A payment waiting for confirmations puts the order on hold; it is paid when it confirms.
  const o9 = cmd("wc-create-order", { product_id: setup.product_id });
  cmd("wc-pay", { order_id: o9.id });
  const [inv9] = await invoiceFor(o9.id);
  await mockPost("/__mock/confirming", { invoice_id: inv9.id });
  wp("cron", "event", "run", "payvify_wc_poll_invoices");
  order = cmd("wc-order", { order_id: o9.id });
  check("WooCommerce: a confirming payment puts the order on hold (never cancelled as unpaid)", order.status === "on-hold" && order.notes.some((n) => n.includes("waiting for network confirmations")), JSON.stringify({ status: order.status, notes: order.notes }));
  await mockPost("/__mock/pay", { invoice_id: inv9.id, network: "bitcoin", currency: "BTC" });
  check("WooCommerce: the on-hold order is marked paid once the payment confirms", ["processing", "completed"].includes(cmd("wc-order", { order_id: o9.id }).status));

  // Euro store.
  cmd("setup-wc", { currency: "EUR" });
  const o5 = cmd("wc-create-order", { product_id: setup.product_id, currency: "EUR" });
  cmd("wc-pay", { order_id: o5.id });
  const [inv5] = await invoiceFor(o5.id);
  check("WooCommerce: EUR store sends EUR", inv5 && inv5.amount_currency === "EUR" && inv5.requested_amount === 25, JSON.stringify(inv5));
  const paid5 = await mockPost("/__mock/pay", { invoice_id: inv5.id, network: "base", currency: "EURC" });
  order = cmd("wc-order", { order_id: o5.id });
  check("WooCommerce: EUR order marked paid", paid5.delivery?.http_status === 200 && ["processing", "completed"].includes(order.status), JSON.stringify(paid5.delivery));
  cmd("setup-wc", { currency: "GBP" });
  check("WooCommerce: hidden at checkout for a GBP store", cmd("wc-available").available === false);
  cmd("setup-wc", { currency: "USD" });
  check("WooCommerce: offered again for a USD store", cmd("wc-available").available === true);

  // Pretty permalinks: the endpoint answers without redirects at both addresses.
  wp("rewrite", "structure", "/%postname%/", "--hard");
  const pretty = cmd("wc-blocks").webhook_url;
  check("WooCommerce: pretty permalink webhook URL", pretty === `${SITE}/wc-api/wc_payvify_gateway/`, pretty);
  const pending = signedBody({ invoice_id: pay2c.order.meta._payvify_invoice_id, order_id: String(o2.id), status: "pending" });
  for (const url of [pretty, `${SITE}/?wc-api=wc_payvify_gateway`]) {
    const r = await http(url, { method: "POST", headers: { "Content-Type": "application/json", "X-Payvify-Signature": pending.signature }, body: pending.raw, redirect: "manual" });
    check(`WooCommerce: signed webhook to ${url.replace(SITE, "")} answers 200 without a redirect`, r.status === 200 && r.json?.received === true, `HTTP ${r.status} ${r.location || ""} ${r.text.slice(0, 200)}`);
  }
  const bad = await http(pretty, { method: "POST", headers: { "Content-Type": "application/json", "X-Payvify-Signature": "sha256=" + "0".repeat(64) }, body: pending.raw, redirect: "manual" });
  check("WooCommerce: unsigned webhook answers 401", bad.status === 401, `HTTP ${bad.status}`);
  const get = await http(pretty, { redirect: "manual" });
  check("WooCommerce: GET on the webhook answers 405", get.status === 405, `HTTP ${get.status}`);
  wp("rewrite", "structure", "", "--hard");
}

async function eddScenario(setup) {
  console.log("Easy Digital Downloads");
  check("EDD: Payvify is an enabled gateway", setup.enabled.includes("payvify"), JSON.stringify(setup));
  check("EDD: status check scheduled in WP-Cron", Boolean(setup.cron_next), JSON.stringify(setup));
  check("EDD: webhook URL is ?edd-listener=payvify", setup.webhook_url === `${SITE}/index.php?edd-listener=payvify`, setup.webhook_url);

  // Checkout over HTTP: add to cart, open the checkout, submit the purchase form.
  const jar = new Jar();
  await http(`${SITE}/?edd_action=add_to_cart&download_id=${setup.download_id}`, { jar, redirect: "manual" });
  const page = await http(setup.checkout_url, { jar });
  const nonce = (page.text.match(/name="edd-process-checkout-nonce" value="([^"]+)"/) || [])[1] || "";
  check("EDD: checkout page shows the Payvify description and form", page.status === 200 && nonce !== "" && page.text.includes("You choose the coin on the next page"), `HTTP ${page.status}, nonce ${nonce ? "found" : "missing"}`);
  const form = new URLSearchParams({ edd_email: "buyer@example.com", edd_first: "Test", edd_last: "Buyer", edd_action: "purchase", "edd-gateway": "payvify", "edd-process-checkout-nonce": nonce });
  const submitted = await http(setup.checkout_url, { jar, method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form.toString(), redirect: "manual" });
  check("EDD: purchase redirects to the Payvify payment page", submitted.status >= 300 && submitted.status < 400 && (submitted.location || "").startsWith(`${MOCK_PUBLIC}/pay/inv_`), `HTTP ${submitted.status} ${submitted.location || submitted.text.slice(0, 300)}`);
  const invoiceId = ((submitted.location || "").match(/inv_[a-f0-9]+/) || [])[0];
  const invoices = await mockGet("/__mock/invoices");
  const inv = invoices.find((i) => i.id === invoiceId);
  const orderId = inv ? Number(inv.order_id) : 0;
  check("EDD: invoice created with the order total, USD and the order id", inv && inv.requested_amount === 15 && inv.amount_currency === "USD" && orderId > 0, JSON.stringify(inv));
  check("EDD: invoice carries the listener, return URL and metadata", inv && inv.callback_url === `${SITE}/index.php?edd-listener=payvify` && inv.success_url.includes("payment-confirmation=payvify") && inv.metadata.platform === "easy-digital-downloads", JSON.stringify(inv));
  if (!inv) return;
  let order = cmd("edd-order", { order_id: orderId });
  check("EDD: order recorded as pending with the gateway", order.status === "pending" && order.gateway === "payvify", JSON.stringify(order));

  const paid = await mockPost("/__mock/pay", { invoice_id: inv.id, network: "base", currency: "USDC" });
  order = cmd("edd-order", { order_id: orderId });
  check("EDD: signed paid webhook answered 200", paid.delivery?.http_status === 200 && paid.delivery.response_body.includes("Order marked paid"), JSON.stringify(paid.delivery));
  check("EDD: order completed with the transaction id", order.status === "complete" && order.transaction_id === paid.invoice.tx_hash, JSON.stringify({ status: order.status, tx: order.transaction_id }));
  check("EDD: order note names the coin, network and transaction", order.notes.some((n) => n.includes(`Payvify payment confirmed: ${paid.invoice.pay_amount} USDC on Base. Transaction: ${paid.invoice.tx_hash}`)), order.notes.join(" | "));
  const notes = order.notes.length;
  const again = await mockPost("/__mock/webhook", { invoice_id: inv.id, status: "paid" });
  check("EDD: a second paid webhook is a no-op", again.http_status === 200 && again.response_body.includes("Payment already recorded") && cmd("edd-order", { order_id: orderId }).notes.length === notes, `${again.http_status} ${again.response_body}`);

  const s2 = cmd("edd-start", { download_id: setup.download_id });
  check("EDD: start_payment returns the payment page", s2.redirect.startsWith(`${MOCK_PUBLIC}/pay/inv_`), JSON.stringify(s2));
  const [inv2] = await invoiceFor(s2.order_id);
  for (const [tamper, code] of [["signature", 401], ["stale_timestamp", 400], ["invoice_id", 400]]) {
    const r = await mockPost("/__mock/webhook", { invoice_id: inv2.id, status: "paid", tamper });
    check(`EDD: tampered webhook (${tamper}) refused with ${code}`, r.http_status === code, `${r.http_status} ${r.response_body}`);
  }
  const amount = await mockPost("/__mock/webhook", { invoice_id: inv2.id, status: "paid", tamper: "amount" });
  order = cmd("edd-order", { order_id: s2.order_id });
  check("EDD: wrong amount only adds a review note", amount.http_status === 200 && order.status === "pending" && order.notes.some((n) => n.includes("needs manual review")), `${amount.http_status} ${order.status}`);
  const expired = await mockPost("/__mock/expire", { invoice_id: inv2.id, deliver: true });
  order = cmd("edd-order", { order_id: s2.order_id });
  check("EDD: expired webhook adds the note and leaves the order pending", expired.delivery?.http_status === 200 && order.status === "pending" && order.notes.some((n) => n.includes("Payvify invoice expired without payment")), JSON.stringify(expired.delivery));

  const s3 = cmd("edd-start", { download_id: setup.download_id });
  const [inv3] = await invoiceFor(s3.order_id);
  await mockPost("/__mock/pay", { invoice_id: inv3.id, network: "bitcoin", currency: "BTC", deliver: false });
  wp("cron", "event", "run", "payvify_edd_poll_invoices");
  check("EDD: WP-Cron status check completes the order", cmd("edd-order", { order_id: s3.order_id }).status === "complete");

  const s4 = cmd("edd-start", { download_id: setup.download_id });
  const [inv4] = await invoiceFor(s4.order_id);
  await mockPost("/__mock/pay", { invoice_id: inv4.id, network: "litecoin", currency: "LTC", deliver: false });
  const back = await http(inv4.success_url.replace(/^https?:\/\/[^/]+/, SITE));
  check("EDD: return-page check completes the order", back.status === 200 && cmd("edd-order", { order_id: s4.order_id }).status === "complete", `HTTP ${back.status} ${inv4.success_url}`);

  // A lost answer: the same request again gets the same invoice back (200), noted as already open.
  const s5 = cmd("edd-start", { download_id: setup.download_id });
  cmd("edd-forget-invoice", { order_id: s5.order_id });
  const again5 = cmd("edd-invoice-url", { order_id: s5.order_id });
  const creates5 = (await mockGet("/__mock/creates")).filter((c) => c.order_id === String(s5.order_id));
  check("EDD: a repeated request gets the same open invoice back with HTTP 200", creates5.map((c) => c.status).join(",") === "201,200" && again5.url === s5.redirect && (await invoiceFor(s5.order_id)).length === 1, JSON.stringify({ creates5, first: s5.redirect, again: again5.url }));
  check("EDD: a handed-back invoice gets an \"already open\" note, never a second \"created\" note", again5.order.notes.filter((n) => n.includes(" created for ")).length === 1 && again5.order.notes.filter((n) => n.includes("was already open for this order and is used again")).length === 1, again5.order.notes.join(" | "));
  const [inv5] = await invoiceFor(s5.order_id);
  await mockPost("/__mock/expires-in", { invoice_id: inv5.id, seconds: 60 });
  const third = cmd("edd-invoice-url", { order_id: s5.order_id });
  const invs5 = await invoiceFor(s5.order_id);
  const newest5 = invs5.find((i) => i.id !== inv5.id);
  check("EDD: an invoice with under two minutes left is replaced, the request naming it", invs5.length === 2 && newest5 && newest5.metadata.replaces_invoice === inv5.id && third.url === `${MOCK_PUBLIC}/pay/${newest5.id}`, JSON.stringify({ invs5, url: third.url }));
}

/* ------------------------------------------------------------------------- */

async function runOnce() {
  try {
    await mockPost("/__mock/reset", {});
    const dbImage = await setupDocker();
    const plugins = await installSite();
    const versions = cmd("versions");
    console.log(`  database ${dbImage}; WordPress ${versions.wordpress}, WooCommerce ${versions.woocommerce}, Easy Digital Downloads ${versions.edd}, PHP ${versions.php}`);
    console.log(`  plugins: ${plugins.map((p) => `${p.name} ${p.version} (${p.status})`).join(", ")}`);
    check("Payvify for WooCommerce 2.0.0 installed from its zip and active", plugins.some((p) => p.name === "payvify-woocommerce" && p.status === "active" && p.version === "2.0.0"));
    check("Payvify for Easy Digital Downloads 1.0.0 installed from its zip and active", plugins.some((p) => p.name === "payvify-edd" && p.status === "active" && p.version === "1.0.0"));
    const wcSetup = cmd("setup-wc", { key: KEY, secret: SECRET, base: MOCK_PUBLIC });
    const eddSetup = cmd("setup-edd", { key: KEY, secret: SECRET, base: MOCK_PUBLIC });
    const visit = await adminVisit();
    check("Admin login and first wp-admin visit", visit.login === 302 && visit.admin === 200, JSON.stringify({ login: visit.login, admin: visit.admin, url: visit.url }));
    await adminChecks(visit.jar);
    await wooScenario(wcSetup);
    await eddScenario(eddSetup);
    const log = docker(["exec", CLI, "sh", "-c", "cat /var/www/html/wp-content/uploads/wc-logs/payvify-*.log 2>/dev/null; true"], { allowFail: true }).stdout;
    check("Debug log has entries and never contains the key or secret", log.length > 0 && !log.includes(KEY) && !log.includes(SECRET), `${log.length} bytes`);
  } catch (e) {
    check("scenario ran to the end", false, e instanceof Error ? e.stack : String(e));
  }
}

async function main() {
  console.log(`Payvify WordPress plugins: real-platform test (site ${SITE}, mock ${MOCK})`);
  startMock();
  for (let i = 0; i < 30; i++) {
    try {
      if ((await rawRequest(`${MOCK}/__mock/health`)).status === 200) break;
    } catch { /* starting */ }
    await wait(200);
  }
  const attempts = Number(process.env.PV_WP_ATTEMPTS || 4);
  for (let attempt = 1; attempt <= attempts; attempt++) {
    results.length = 0;
    interrupted = false;
    containersStarted = false;
    await runOnce();
    if (!interrupted) break;
    console.log(`\n  Docker restarted during attempt ${attempt}; its results are discarded${attempt < attempts ? ", starting again on fresh containers" : ""}.\n`);
  }
  mock.kill();
  if (!KEEP) removeAll();
  const failed = results.filter((r) => !r.ok);
  if (interrupted) console.log("The last attempt was also interrupted by Docker restarts: results are not reliable.");
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
  process.exit(failed.length || interrupted ? 1 : 0);
}

main();
