#!/usr/bin/env node
// Real-platform test of the Payvify OpenCart extension: OpenCart 4 in Docker
// (php:8.2-apache + mariadb:11), the Payvify mock API on the host, and a
// merchant and a customer driven over HTTP exactly as a browser would.
//
//   node scripts/plugin-tests/opencart/e2e/run.mjs [--version 4.0.2.3] [--zip path/to/payvify.ocmod.zip] [--keep]
//
// Containers pv-oc-db and pv-oc-web, network pv-oc-net, web port 8083, mock
// port 4103. They are removed at the end unless --keep is given. Nothing here
// touches the Payvify database or any external service other than GitHub
// (the OpenCart release zip, fetched while building the image).
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const HERE = fileURLToPath(new URL(".", import.meta.url));
const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : fallback;
};
const flag = (name) => argv.includes(`--${name}`);

const OC_VERSION = opt("version", "4.0.2.3");
const KEEP = flag("keep");
const WEB_PORT = 8083;
const MOCK_PORT = 4103;
const NET = "pv-oc-net";
const DB = "pv-oc-db";
const WEB = "pv-oc-web";
const IMAGE = `pv-oc-web:${OC_VERSION}`;
// MariaDB 11. The plain mariadb:11 tag on this machine is a broken pull, so the UBI 9 build of the same release is the default.
const DB_IMAGE = opt("db-image", "mariadb:11-ubi9");
const DOCKER = process.env.DOCKER_BIN || (process.platform === "win32" ? "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe" : "docker");
const STORE = `http://localhost:${WEB_PORT}/`;
const MOCK = `http://127.0.0.1:${MOCK_PORT}`;
const KEY = "pvf_live_" + randomBytes(24).toString("hex");
const SECRET = "whsec_" + randomBytes(24).toString("hex");
const ADMIN_PASSWORD = randomBytes(9).toString("hex");
const DB_PASSWORD = randomBytes(9).toString("hex");

let failures = 0;
let passes = 0;

function check(name, condition, detail = "") {
  if (condition) {
    passes++;
    console.log(`  ok   ${name}`);
  } else {
    failures++;
    console.log(`  FAIL ${name}${detail ? `\n       ${String(detail).slice(0, 1500)}` : ""}`);
  }
}

function docker(args, { allowFail = false, input } = {}) {
  let res;
  // On a busy Windows host, starting docker.exe itself sometimes fails for a moment (UNKNOWN, EBUSY): retry that.
  for (let attempt = 0; attempt < 6; attempt++) {
    res = spawnSync(DOCKER, args, { encoding: "utf8", input, maxBuffer: 64 * 1024 * 1024 });
    if (!res.error) break;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
  }
  if (res.error) {
    if (allowFail) return { status: -1, stdout: "", stderr: String(res.error) };
    throw res.error;
  }
  if (res.status !== 0 && !allowFail) {
    throw new Error(`docker ${args.slice(0, 3).join(" ")} failed (${res.status}): ${(res.stderr || res.stdout).slice(0, 2000)}`);
  }
  return res;
}

function sql(query) {
  const res = docker(["exec", DB, "mariadb", "-uroot", `-p${DB_PASSWORD}`, "-N", "-B", "opencart", "-e", query]);
  return res.stdout.split("\n").filter(Boolean).map((line) => line.split("\t"));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------- zip

function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

/** Same layout and normalisation as scripts/build-plugins.mjs, so the bytes match the download. */
function buildZip(pkgDir) {
  const entries = listFiles(pkgDir)
    .map((full) => ({ full, name: relative(pkgDir, full).split(sep).join("/") }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map(({ full, name }) => {
      const raw = readFileSync(full);
      const text = /\.(php|js|json|txt|md|twig|xml|html|css)$/.test(name);
      return { name, data: text ? Buffer.from(raw.toString("utf8").replace(/\r\n/g, "\n"), "utf8") : raw };
    });
  const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const compressed = deflateRawSync(data, { level: 9 });
    const deflate = compressed.length < data.length;
    const body = deflate ? compressed : data;
    const crc = crc32(data) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, body);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x031e, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + body.length;
  }
  const size = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

// ---------------------------------------------------------------- HTTP with cookies

class Browser {
  cookies = new Map();

  async request(method, url, { form, body, headers = {}, follow = false } = {}) {
    const h = { ...headers };
    if (this.cookies.size) h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    let payload = body;
    if (form) {
      payload = new URLSearchParams(form).toString();
      h["Content-Type"] = "application/x-www-form-urlencoded";
    }
    h["X-Requested-With"] = h["X-Requested-With"] || "XMLHttpRequest";
    const res = await fetch(url, { method, headers: h, body: payload, redirect: follow ? "follow" : "manual", signal: AbortSignal.timeout(60000) });
    for (const line of res.headers.getSetCookie?.() || []) {
      const [pair] = line.split(";");
      const i = pair.indexOf("=");
      if (i > 0) this.cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, location: res.headers.get("location") || "", text, json };
  }
}

const decode = (url) => String(url || "").replace(/&amp;/g, "&");

async function mock(method, path, body) {
  const res = await fetch(MOCK + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  return res.json();
}

// ---------------------------------------------------------------- environment

function cleanup() {
  docker(["rm", "-f", "-v", WEB, DB], { allowFail: true });
  docker(["network", "rm", NET], { allowFail: true });
}

async function startEnvironment() {
  cleanup();
  if (docker(["image", "inspect", IMAGE], { allowFail: true }).status !== 0 || flag("rebuild")) {
    console.log(`building ${IMAGE} (downloads OpenCart ${OC_VERSION} from GitHub)`);
    docker(["build", "-t", IMAGE, "--build-arg", `OC_VERSION=${OC_VERSION}`, HERE]);
  }
  docker(["network", "create", NET]);
  docker(["run", "-d", "--name", DB, "--network", NET, "-e", `MARIADB_ROOT_PASSWORD=${DB_PASSWORD}`, "-e", "MARIADB_DATABASE=opencart", DB_IMAGE]);
  let ready = false;
  for (let i = 0; i < 90 && !ready; i++) {
    await sleep(1000);
    ready = docker(["exec", DB, "mariadb", "-uroot", `-p${DB_PASSWORD}`, "-e", "SELECT 1"], { allowFail: true }).status === 0;
  }
  if (!ready) throw new Error(`the database did not start: ${docker(["logs", DB], { allowFail: true }).stderr.slice(-800)}`);
  docker(["run", "-d", "--name", WEB, "--network", NET, "-p", `${WEB_PORT}:80`, "--add-host", "host.docker.internal:host-gateway", IMAGE]);
  const install = docker(["exec", "-w", "/var/www/html/install", WEB, "php", "cli_install.php", "install",
    "--username", "admin", "--password", ADMIN_PASSWORD, "--email", "admin@example.com",
    "--http_server", STORE, "--db_driver", "mysqli", "--db_hostname", DB, "--db_username", "root",
    "--db_password", DB_PASSWORD, "--db_database", "opencart", "--db_port", "3306", "--db_prefix", "oc_"]);
  check(`OpenCart ${OC_VERSION} installed`, /success/i.test(install.stdout), install.stdout);
  docker(["exec", WEB, "sh", "-c", "rm -rf /var/www/html/install && chown -R www-data:www-data /var/www/html"]);
  // Guest checkout without a captcha, so the test can fill the checkout form.
  sql("UPDATE oc_setting SET `value` = '' WHERE `key` = 'config_captcha'");
}

function startMock() {
  const child = spawn(process.execPath, [join(ROOT, "scripts", "plugin-mock-api", "server.mjs"), "--port", String(MOCK_PORT), "--key", KEY, "--secret", SECRET, "--public-url", `http://host.docker.internal:${MOCK_PORT}`], { stdio: ["ignore", "pipe", "inherit"] });
  return new Promise((resolve, reject) => {
    child.stdout.on("data", (d) => {
      if (String(d).includes("mock api")) resolve(child);
    });
    child.on("exit", (code) => reject(new Error(`mock API exited (${code})`)));
  });
}

// ---------------------------------------------------------------- merchant and customer

async function adminLogin() {
  const browser = new Browser();
  const page = await browser.request("GET", `${STORE}admin/index.php?route=common/login`);
  const match = page.text.match(/common\/login\.login(?:&amp;|&)login_token=([a-zA-Z0-9]+)/);
  if (!match) throw new Error("login form not found");
  const res = await browser.request("POST", `${STORE}admin/index.php?route=common/login.login&login_token=${match[1]}`, { form: { username: "admin", password: ADMIN_PASSWORD } });
  const redirect = decode(res.json?.redirect);
  const token = new URL(redirect).searchParams.get("user_token");
  if (!token) throw new Error(`login failed: ${res.text.slice(0, 300)}`);
  browser.token = token;
  browser.url = (route, extra = "") => `${STORE}admin/index.php?route=${route}&user_token=${token}${extra}`;
  return browser;
}

function settingsForm(overrides = {}) {
  return {
    payment_payvify_status: "1",
    payment_payvify_title: "Pay with crypto",
    payment_payvify_description: "Pay with USDC, USDT, Bitcoin, Ethereum, Solana and more.",
    payment_payvify_api_key: KEY,
    payment_payvify_webhook_secret: SECRET,
    payment_payvify_url: `http://host.docker.internal:${MOCK_PORT}`,
    payment_payvify_rail: "",
    payment_payvify_order_status_id: "1",
    payment_payvify_paid_status_id: "2",
    payment_payvify_geo_zone_id: "0",
    payment_payvify_sort_order: "1",
    payment_payvify_debug: "1",
    ...overrides,
  };
}

/** A guest checks out one iPhone with flat-rate shipping and confirms with Payvify. */
async function checkout(label, { expectMethod = true, currency = "" } = {}) {
  const shop = new Browser();
  const q = (route) => `${STORE}index.php?route=${route}&language=en-gb`;
  await shop.request("GET", `${STORE}index.php?route=common/home`);
  if (currency) await shop.request("POST", q("common/currency.save"), { form: { code: currency, redirect: `${STORE}index.php?route=common/home` } });
  const add = await shop.request("POST", q("checkout/cart.add"), { form: { product_id: "40", quantity: "1" } });
  if (!add.json?.success) throw new Error(`${label}: add to cart failed: ${add.text.slice(0, 300)}`);
  await shop.request("GET", q("checkout/checkout"));
  const register = await shop.request("POST", q("checkout/register.save"), {
    form: {
      account: "0", customer_group_id: "1", firstname: "Ada", lastname: "Lovelace", email: "ada@example.com", telephone: "0123456789",
      payment_company: "", payment_address_1: "1 Test Street", payment_address_2: "", payment_city: "London", payment_postcode: "N1 1AA", payment_country_id: "222", payment_zone_id: "3563",
      address_match: "0", shipping_firstname: "Ada", shipping_lastname: "Lovelace", shipping_company: "", shipping_address_1: "1 Test Street", shipping_address_2: "", shipping_city: "London", shipping_postcode: "N1 1AA", shipping_country_id: "222", shipping_zone_id: "3563",
      password: "", agree: "1",
    },
  });
  if (!register.json?.success) throw new Error(`${label}: guest details refused: ${register.text.slice(0, 600)}`);
  const quote = await shop.request("GET", q("checkout/shipping_method.quote"));
  if (!quote.json?.shipping_methods) throw new Error(`${label}: no shipping quote: ${quote.text.slice(0, 300)}`);
  const ship = await shop.request("POST", q("checkout/shipping_method.save"), { form: { shipping_method: "flat.flat" } });
  if (!ship.json?.success) throw new Error(`${label}: shipping refused: ${ship.text.slice(0, 300)}`);
  const methods = await shop.request("GET", q("checkout/payment_method.getMethods"));
  const offered = Boolean(methods.json?.payment_methods?.payvify?.option?.payvify?.code === "payvify.payvify");
  if (!expectMethod) return { shop, offered, methods };
  if (!offered) throw new Error(`${label}: Payvify not offered: ${methods.text.slice(0, 600)}`);
  const pay = await shop.request("POST", q("checkout/payment_method.save"), { form: { payment_method: "payvify.payvify" } });
  if (!pay.json?.success) throw new Error(`${label}: payment method refused: ${pay.text.slice(0, 300)}`);
  const confirmPage = await shop.request("GET", q("checkout/confirm.confirm"));
  const button = /data-payvify-url="([^"]+)"/.exec(confirmPage.text);
  if (!button) throw new Error(`${label}: Payvify button missing in the confirm step: ${confirmPage.text.slice(0, 800)}`);
  const confirm = await shop.request("POST", decode(button[1]));
  const orderId = Number(sql("SELECT MAX(order_id) FROM oc_order")[0][0]);
  return { shop, orderId, confirm, button: decode(button[1]), confirmPage };
}

const orderRow = (id) => {
  const [row] = sql(`SELECT order_status_id, total, transaction_id, currency_code FROM oc_order WHERE order_id = ${id}`);
  return { status: Number(row[0]), total: Number(row[1]), tx: row[2] || "", currency: row[3] };
};
const historyOf = (id) => sql(`SELECT order_status_id, notify, comment FROM oc_order_history WHERE order_id = ${id} ORDER BY order_history_id`);
// The mock lists its invoices with "id"; the API calls it invoice_id.
const invoiceFor = async (orderId) => (await mock("GET", "/__mock/invoices")).filter((i) => i.order_id === String(orderId)).map((i) => ({ ...i, invoice_id: i.id }));

// ---------------------------------------------------------------- scenario

async function main() {
  console.log(`Payvify OpenCart extension, OpenCart ${OC_VERSION}`);
  const zipPath = opt("zip", "");
  const zip = zipPath ? readFileSync(zipPath) : buildZip(join(ROOT, "plugins", "opencart", "package"));
  console.log(`  zip ${zipPath || "(built from plugins/opencart/package)"}: ${zip.length} bytes, sha256 ${createHash("sha256").update(zip).digest("hex").slice(0, 16)}...`);

  await startEnvironment();
  const mockApi = await startMock();

  try {
    // --- merchant installs and configures
    const admin = await adminLogin();
    const form = new FormData();
    form.append("file", new Blob([zip], { type: "application/zip" }), "payvify.ocmod.zip");
    const upload = await admin.request("POST", admin.url("marketplace/installer.upload"), { body: form });
    check("Extension Installer accepts payvify.ocmod.zip", Boolean(upload.json?.success), upload.text);

    const [[installId]] = sql("SELECT extension_install_id FROM oc_extension_install WHERE code = 'payvify'");
    let step = await admin.request("GET", admin.url("marketplace/installer.install", `&extension_install_id=${installId}`));
    for (let i = 0; i < 5 && step.json?.next; i++) step = await admin.request("GET", decode(step.json.next));
    check("files extracted into extension/payvify/", docker(["exec", WEB, "test", "-f", "/var/www/html/extension/payvify/catalog/controller/payment/payvify.php"], { allowFail: true }).status === 0, step.text);

    const list = await admin.request("GET", admin.url("extension/payment"));
    check("listed under Extensions > Payments", list.text.includes("Payvify Crypto Payments"), list.text.slice(0, 500));

    const install = await admin.request("GET", admin.url("extension/payment.install", "&extension=payvify&code=payvify"));
    check("payment extension installs", Boolean(install.json?.success), install.text);
    check("payvify_order table created", sql("SHOW TABLES LIKE 'oc_payvify_order'").length === 1);
    check("hourly check registered in OpenCart cron", sql("SELECT action, cycle, status FROM oc_cron WHERE code = 'payvify'")[0]?.join("|") === "extension/payvify/payment/payvify.cron|hour|1");

    const settingsPage = await admin.request("GET", admin.url("extension/payvify/payment/payvify"));
    check("settings page renders", settingsPage.text.includes('id="form-payment"') && settingsPage.text.includes("payvify.callback"), settingsPage.text.slice(0, 500));

    const badSave = await admin.request("POST", admin.url("extension/payvify/payment/payvify.save"), { form: settingsForm({ payment_payvify_api_key: "pvf_live_nope", payment_payvify_url: "http://payvify.io" }) });
    check("invalid settings are refused field by field", Boolean(badSave.json?.error?.api_key && badSave.json?.error?.url), badSave.text);

    const save = await admin.request("POST", admin.url("extension/payvify/payment/payvify.save"), { form: settingsForm() });
    check("settings saved", Boolean(save.json?.success), save.text);

    const test = await admin.request("POST", admin.url("extension/payvify/payment/payvify.test"), { form: { payment_payvify_api_key: "", payment_payvify_url: "" } });
    check("Test connection: valid key (400 from the API)", Boolean(test.json?.success), test.text);
    const testBad = await admin.request("POST", admin.url("extension/payvify/payment/payvify.test"), { form: { payment_payvify_api_key: "pvf_live_" + "0".repeat(48), payment_payvify_url: "" } });
    check("Test connection: wrong key (401)", /rejected the API key/.test(testBad.json?.error || ""), testBad.text);

    const afterSave = await admin.request("GET", admin.url("extension/payvify/payment/payvify"));
    check("settings page never prints the key or secret", !afterSave.text.includes(KEY) && !afterSave.text.includes(SECRET) && afterSave.text.includes(`ends in ${KEY.slice(-4)}`));
    const cronToken = sql("SELECT `value` FROM oc_setting WHERE `key` = 'payment_payvify_cron_token'")[0][0];

    // --- order 1: customer pays, webhook marks it paid
    const one = await checkout("order 1");
    const [inv1] = await invoiceFor(one.orderId);
    check("confirm redirects to the Payvify payment page", decode(one.confirm.json?.redirect) === `http://host.docker.internal:${MOCK_PORT}/pay/${inv1?.invoice_id}`, one.confirm.text);
    const o1 = orderRow(one.orderId);
    check("order is Pending while waiting", o1.status === 1, JSON.stringify(o1));
    check("invoice amount is the order total in USD", inv1 && inv1.requested_amount === Math.round(o1.total * 100) / 100 && inv1.amount_currency === "USD", JSON.stringify({ inv1, o1 }));
    check("callback_url is the store webhook", inv1?.callback_url === `${STORE}index.php?route=extension/payvify/payment/payvify.callback`, inv1?.callback_url);
    check("customer chooses the coin (no network or currency sent)", inv1?.customer_rail === true && inv1?.network_filter === null);
    check("metadata names the platform", inv1?.metadata?.platform === "opencart" && inv1?.metadata?.plugin_version === "1.0.0" && inv1?.metadata?.platform_version === OC_VERSION, JSON.stringify(inv1?.metadata));

    const again = await one.shop.request("POST", one.button);
    check("a second click reuses the open invoice", decode(again.json?.redirect) === decode(one.confirm.json?.redirect) && (await invoiceFor(one.orderId)).length === 1, again.text);

    const paid = await mock("POST", "/__mock/pay", { invoice_id: inv1.invoice_id, network: "base", currency: "USDC" });
    check("webhook answered 200 without redirect", paid.delivery?.http_status === 200 && /"paid"/.test(paid.delivery?.response_body || ""), JSON.stringify(paid.delivery));
    const o1paid = orderRow(one.orderId);
    check("order is Processing after payment", o1paid.status === 2, JSON.stringify(o1paid));
    check("transaction id stored on the order", o1paid.tx === paid.invoice.tx_hash, `${o1paid.tx} vs ${paid.invoice.tx_hash}`);
    const notes1 = historyOf(one.orderId);
    check("payment note added", notes1.some((n) => n[2] === `Payvify payment confirmed: ${paid.invoice.pay_amount} USDC on Base. Transaction: ${paid.invoice.tx_hash}`), JSON.stringify(notes1));

    const count1 = historyOf(one.orderId).length;
    const repeat = await mock("POST", "/__mock/webhook", { invoice_id: inv1.invoice_id });
    check("repeated paid webhook is a no-op", repeat.http_status === 200 && /already_processed/.test(repeat.response_body) && historyOf(one.orderId).length === count1, JSON.stringify(repeat));
    for (const [tamper, status] of [["signature", 401], ["stale_timestamp", 400], ["invoice_id", 400]]) {
      const res = await mock("POST", "/__mock/webhook", { invoice_id: inv1.invoice_id, tamper });
      check(`tampered webhook (${tamper}) refused with ${status}`, res.http_status === status, JSON.stringify(res));
    }

    const back = await one.shop.request("GET", inv1.success_url);
    check("return page sends the paid customer to checkout/success", back.status === 302 && decode(back.location).includes("route=checkout/success"), `${back.status} ${back.location}`);

    // --- order 2: signed webhook with a wrong amount is only noted
    const two = await checkout("order 2");
    const [inv2] = await invoiceFor(two.orderId);
    const wrong = await mock("POST", "/__mock/webhook", { invoice_id: inv2.invoice_id, status: "paid", tamper: "amount" });
    check("amount mismatch answered 200", wrong.http_status === 200 && /amount_review/.test(wrong.response_body), JSON.stringify(wrong));
    check("amount mismatch leaves the order Pending with a review note", orderRow(two.orderId).status === 1 && historyOf(two.orderId).some((n) => n[2].includes("needs a manual check")));

    // --- order 3: webhook blocked, the check URL finds the payment
    const three = await checkout("order 3");
    const [inv3] = await invoiceFor(three.orderId);
    await mock("POST", "/__mock/pay", { invoice_id: inv3.invoice_id, network: "tron", currency: "USDT", deliver: false });
    check("without a webhook the order stays Pending", orderRow(three.orderId).status === 1);
    const shopper = new Browser();
    const poll = await shopper.request("GET", `${STORE}index.php?route=extension/payvify/payment/payvify.cron&token=${cronToken}`);
    check("check URL runs", poll.status === 200 && poll.json?.paid >= 1, `${poll.status} ${poll.text}`);
    check("check URL marked the order paid", orderRow(three.orderId).status === 2 && historyOf(three.orderId).some((n) => n[2].includes("on TRON")));
    const noToken = await shopper.request("GET", `${STORE}index.php?route=extension/payvify/payment/payvify.cron&token=${"0".repeat(32)}`);
    check("check URL refuses a wrong token", noToken.status === 403, `${noToken.status} ${noToken.text}`);

    // --- order 4: OpenCart's own cron (cron/cron) runs the hourly check
    const four = await checkout("order 4");
    const [inv4] = await invoiceFor(four.orderId);
    await mock("POST", "/__mock/pay", { invoice_id: inv4.invoice_id, network: "bitcoin", currency: "BTC", deliver: false });
    sql("UPDATE oc_cron SET date_modified = DATE_SUB(NOW(), INTERVAL 2 HOUR) WHERE code = 'payvify'");
    const cron = await shopper.request("GET", `${STORE}index.php?route=cron/cron`);
    check("OpenCart cron runs the Payvify check", cron.status === 200 && orderRow(four.orderId).status === 2, `${cron.status} ${cron.text.slice(0, 300)} status ${orderRow(four.orderId).status}`);

    // --- order 5: invoice expires
    const five = await checkout("order 5");
    const [inv5] = await invoiceFor(five.orderId);
    const expired = await mock("POST", "/__mock/expire", { invoice_id: inv5.invoice_id, deliver: true });
    check("expired webhook answered 200", expired.delivery?.http_status === 200, JSON.stringify(expired.delivery));
    check("expired: note added, order still Pending", orderRow(five.orderId).status === 1 && historyOf(five.orderId).some((n) => n[2] === `Payvify invoice expired without payment (${inv5.invoice_id}).`));
    const backExpired = await five.shop.request("GET", inv5.success_url);
    check("return page after expiry goes back to the cart", backExpired.status === 302 && decode(backExpired.location).includes("route=checkout/cart"), `${backExpired.status} ${backExpired.location}`);
    const retry = await five.shop.request("POST", five.button);
    check("the customer can pay again with a new invoice", Boolean(retry.json?.redirect) && (await invoiceFor(five.orderId)).length === 2, retry.text);

    // The shipping cost changes after the order was placed and the customer confirms again.
    // OpenCart 4 keeps the old Pending order in the session without updating it, so the
    // extension must refuse to charge it for a cart it no longer matches.
    const route = (r) => `${STORE}index.php?route=${r}&language=en-gb`;
    sql("UPDATE oc_setting SET `value` = '15.00' WHERE `key` = 'shipping_flat_cost'");
    await five.shop.request("GET", route("checkout/shipping_method.quote"));
    await five.shop.request("POST", route("checkout/shipping_method.save"), { form: { shipping_method: "flat.flat" } });
    await five.shop.request("GET", route("checkout/payment_method.getMethods"));
    await five.shop.request("POST", route("checkout/payment_method.save"), { form: { payment_method: "payvify.payvify" } });
    await five.shop.request("GET", route("checkout/confirm.confirm"));
    const stale = await five.shop.request("POST", five.button);
    const newest = Number(sql("SELECT MAX(order_id) FROM oc_order")[0][0]);
    const refused = decode(stale.json?.redirect).includes("route=checkout/cart");
    const remade = newest > five.orderId && (await invoiceFor(newest)).some((i) => i.requested_amount === Math.round(orderRow(newest).total * 100) / 100);
    check(`a cart changed after the order was placed is not charged on the old order (${refused ? "refused, back to the cart" : "OpenCart made a new order"})`, (await invoiceFor(five.orderId)).length === 2 && (refused || remade), stale.text);
    sql("UPDATE oc_setting SET `value` = '5.00' WHERE `key` = 'shipping_flat_cost'");

    // --- order 8: the answer of the first confirm was lost; then an invoice with under two minutes left
    const eight = await checkout("order 8");
    const [inv8] = await invoiceFor(eight.orderId);
    sql(`DELETE FROM oc_payvify_order WHERE order_id = ${eight.orderId}`);
    const again8 = await eight.shop.request("POST", eight.button);
    const creates8 = (await mock("GET", "/__mock/creates")).filter((c) => c.order_id === String(eight.orderId));
    const rows8 = sql(`SELECT invoice_id FROM oc_payvify_order WHERE order_id = ${eight.orderId}`);
    check("a repeated confirm gets the same open invoice back with HTTP 200, stored once", creates8.map((c) => c.status).join(",") === "201,200" && decode(again8.json?.redirect) === decode(eight.confirm.json?.redirect) && rows8.length === 1 && rows8[0][0] === inv8.invoice_id,
      JSON.stringify({ creates8, again: again8.text, rows8 }));
    const notes8 = historyOf(eight.orderId);
    check("the handed-back invoice is noted as already open, never as created twice", notes8.filter((n) => n[2].includes(" created for ")).length === 1 && notes8.filter((n) => n[2].includes("was already open for this order")).length === 1, JSON.stringify(notes8));
    await mock("POST", "/__mock/expires-in", { invoice_id: inv8.invoice_id, seconds: 60 });
    sql(`UPDATE oc_payvify_order SET expires_at = UNIX_TIMESTAMP() + 60 WHERE invoice_id = '${inv8.invoice_id}'`);
    const short8 = await eight.shop.request("POST", eight.button);
    const invs8 = await invoiceFor(eight.orderId);
    const newest8 = invs8.find((i) => i.invoice_id !== inv8.invoice_id);
    check("an invoice with under two minutes left is replaced, the request naming it", invs8.length === 2 && newest8?.metadata?.replaces_invoice === inv8.invoice_id && decode(short8.json?.redirect) === `http://host.docker.internal:${MOCK_PORT}/pay/${newest8?.invoice_id}`,
      JSON.stringify({ short8: short8.text, invs8: invs8.map((i) => [i.invoice_id, i.metadata?.replaces_invoice || null]) }));

    // --- order 6: EUR is sent as EUR and paid
    const six = await checkout("order 6", { currency: "EUR" });
    const [inv6] = await invoiceFor(six.orderId);
    const o6 = orderRow(six.orderId);
    const [[eurValue]] = sql(`SELECT currency_value FROM oc_order WHERE order_id = ${six.orderId}`);
    check("EUR order sent in EUR at the order's rate", o6.currency === "EUR" && inv6?.amount_currency === "EUR" && inv6.requested_amount === Math.round(o6.total * Number(eurValue) * 100) / 100, JSON.stringify({ o6, eurValue, inv6: inv6 && { amount_currency: inv6.amount_currency, requested_amount: inv6.requested_amount } }));
    const paid6 = await mock("POST", "/__mock/pay", { invoice_id: inv6.invoice_id, network: "solana", currency: "EURC" });
    check("EUR order paid from the signed EUR amount", paid6.delivery?.http_status === 200 && orderRow(six.orderId).status === 2, JSON.stringify(paid6.delivery));

    // --- order 7: GBP is converted to USD with OpenCart's rate, and the rate is saved
    const seven = await checkout("order 7", { currency: "GBP" });
    const [inv7] = await invoiceFor(seven.orderId);
    const o7 = orderRow(seven.orderId);
    const [[gbpValue]] = sql(`SELECT currency_value FROM oc_order WHERE order_id = ${seven.orderId}`);
    const [[rate7, orderAmount7]] = sql(`SELECT rate, order_amount FROM oc_payvify_order WHERE order_id = ${seven.orderId}`);
    const gbpAmount = Math.round(o7.total * Number(gbpValue) * 100) / 100;
    check("GBP order converted to USD with OpenCart's rate", o7.currency === "GBP" && inv7?.amount_currency === "USD" && Math.abs(Number(rate7) - 1 / Number(gbpValue)) < 1e-9 && Number(orderAmount7) === gbpAmount && inv7.requested_amount === Math.round(gbpAmount * Number(rate7) * 100) / 100, JSON.stringify({ o7, gbpValue, rate7, orderAmount7, requested: inv7?.requested_amount }));
    check("the conversion is written in the order history", historyOf(seven.orderId).some((n) => n[2].includes(`order total ${gbpAmount.toFixed(2)} GBP converted at 1 GBP =`)), JSON.stringify(historyOf(seven.orderId)));
    const paid7 = await mock("POST", "/__mock/pay", { invoice_id: inv7.invoice_id });
    check("GBP order paid", paid7.delivery?.http_status === 200 && orderRow(seven.orderId).status === 2, JSON.stringify(paid7.delivery));

    // --- admin order tab
    const info = await admin.request("GET", admin.url("sale/order.info", `&order_id=${one.orderId}`));
    check("Payvify tab on the order page", info.text.includes('id="payvify-order"') && info.text.includes(inv1.invoice_id), info.text.slice(0, 300));

    // --- logs
    const errorLog = docker(["exec", WEB, "sh", "-c", "cat /var/www/html/system/storage/logs/error.log 2>/dev/null; true"]).stdout;
    const payvifyLog = docker(["exec", WEB, "sh", "-c", "cat /var/www/html/system/storage/logs/payvify.log 2>/dev/null; true"]).stdout;
    const apacheLog = docker(["logs", WEB], { allowFail: true });
    const phpProblems = `${errorLog}\n${apacheLog.stderr}`.split("\n").filter((l) => /payvify/i.test(l) && /(Notice|Warning|Deprecated|Fatal|Unknown|Exception)/i.test(l));
    check("no PHP notices, warnings or errors from the extension", phpProblems.length === 0, phpProblems.join("\n"));
    check("debug log written", payvifyLog.includes("DEBUG"), payvifyLog.slice(0, 300));
    check("no API key or webhook secret in any log", ![errorLog, payvifyLog, apacheLog.stdout, apacheLog.stderr].some((t) => t.includes(KEY) || t.includes(SECRET)));

    // --- uninstall keeps the records
    const uninstall = await admin.request("GET", admin.url("extension/payment.uninstall", "&extension=payvify&code=payvify"));
    check("uninstall removes the hourly check and keeps the invoice records", Boolean(uninstall.json?.success) && sql("SELECT COUNT(*) FROM oc_cron WHERE code = 'payvify'")[0][0] === "0" && Number(sql("SELECT COUNT(*) FROM oc_payvify_order")[0][0]) >= 6);
  } finally {
    mockApi.kill();
    if (KEEP) {
      // A throwaway login for the local test container only.
      console.log(`\n  kept: ${STORE}admin/ (user admin, password ${ADMIN_PASSWORD}); remove with: docker rm -f -v ${WEB} ${DB} && docker network rm ${NET}`);
    } else {
      cleanup();
    }
  }

  console.log(`\nOpenCart ${OC_VERSION}: ${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  if (!KEEP) cleanup();
  process.exit(1);
});
