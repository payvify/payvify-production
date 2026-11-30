import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CONTENT_CORRECTIONS_MARKER_KEY,
  FEE_LIMIT_RULES,
  PLUGIN_AND_API_RULES,
  PROFILE_AND_COUNT_RULES,
  TESTNET_RULES,
  correctContentRow,
  correctContentText,
} from "../src/lib/content-corrections";
import { VERTICAL_ARTICLES, VERTICAL_GUIDES } from "../src/lib/content-verticals";
import { applySettingsText, parseSettingsToken } from "../src/lib/settings-text";
import { en } from "../src/i18n/en";
import { SEED_ARTICLES_PART_1 } from "../src/lib/seed-articles-part1";
import { SEED_ARTICLES_PART_2 } from "../src/lib/seed-articles-part2";
import { SEED_BLOG_LOT_1 } from "../src/lib/seed-blog-lot1";
import { SEED_BLOG_LOT_2 } from "../src/lib/seed-blog-lot2";
import { SEED_BLOG_LOT_3 } from "../src/lib/seed-blog-lot3";
import { SEED_GUIDES_TRACK_1 } from "../src/lib/seed-guides-track1";
import { SEED_GUIDES_TRACK_2 } from "../src/lib/seed-guides-track2";
import { SEED_GUIDES_TRACK_3 } from "../src/lib/seed-guides-track3";
import { SEED_GUIDES_TRACK_4 } from "../src/lib/seed-guides-track4";

test("removes the audit claim from statements about the router", () => {
  assert.equal(
    correctContentText("settling inside an audited Solidity router, businesses"),
    "settling inside a Solidity router, businesses"
  );
  assert.equal(
    correctContentText("**`PayvifyRouter.sol`**, an audited pass-through atomic splitter deployed"),
    "**`PayvifyRouter.sol`**, a pass-through atomic splitter deployed"
  );
  assert.equal(
    correctContentText("resolves to 'router_split' whenever an audited PayvifyRouter smart contract is configured"),
    "resolves to 'router_split' whenever a PayvifyRouter smart contract is configured"
  );
});

test("leaves accurate uses of the word alone", () => {
  const untouched = [
    "(audited OpenZeppelin v5 `ReentrancyGuard` + `SafeERC20`",
    "Independent security auditors and launch engineers",
    "Select a reputable, audited EVM-compatible wallet.",
    "settlements land directly inside an audited vault with zero single-key insider risk",
    "the fastest-reconciling global ledger their finance team has ever audited.",
  ];
  for (const text of untouched) {
    assert.equal(correctContentText(text), text);
  }
});

test("removes the screening latency figure in every position it appears", () => {
  const cases: Array<[string, string]> = [
    ["| **Pre-settlement <1ms OFAC/exploit wallet AML screening** |", "| **Pre-settlement OFAC/exploit wallet AML screening** |"],
    ["Payvify runs deterministic `<1ms` automated screening on", "Payvify runs deterministic automated screening on"],
    ["- **Clean Wallet:** Registration proceeds in `<1ms`.", "- **Clean Wallet:** Registration proceeds."],
    ["**<60 seconds** (`<1ms` automated `0x` wallet check)", "**<60 seconds** (automated `0x` wallet check)"],
    ["while Payvify's `<1ms` [automated AML sanctions screening](/no-kyc-compliance) keeps", "while Payvify's [automated AML sanctions screening](/no-kyc-compliance) keeps"],
    ["pre-verification [`<1ms` automated AML engine](/no-kyc-compliance) screens", "pre-verification [automated AML engine](/no-kyc-compliance) screens"],
    ["**Zero chargebacks** + `<1ms` [on-chain AML hygiene](/no-kyc-compliance) |", "**Zero chargebacks** + [on-chain AML hygiene](/no-kyc-compliance) |"],
    ["Sub-millisecond (`<1ms`) automated screening against public OFAC", "Automated screening against public OFAC"],
    ["tables in under 1 millisecond (<1ms)—adding zero external API latency and preserving", "tables with one indexed lookup—adding no third-party API call and preserving"],
    ["passes through sub-millisecond OFAC sanctions and exploit-address screening", "passes through automated OFAC sanctions and exploit-address screening"],
    ["anti-replay in local SQLite in <1ms BEFORE making a single outbound RPC call", "anti-replay in the database BEFORE making a single outbound RPC call"],
    ["| **Real-time `<1ms`** `strict` / `flag_only` screening |", "| **Real-time** `strict` / `flag_only` screening |"],
    ["cross-invoice replays in `<1ms` before even making an RPC call", "cross-invoice replays before even making an RPC call"],
  ];
  for (const [before, after] of cases) {
    const corrected = correctContentText(before);
    assert.equal(corrected, after);
    assert.equal(corrected.includes("1ms"), false);
  }
});

test("rewords uptime figures presented as a result", () => {
  assert.equal(
    correctContentText("Multi-RPC Failover and Circuit Breakers: Achieving 99.99% Verification Uptime Across EVM Chains"),
    "Multi-RPC Failover and Circuit Breakers: Keeping Verification Available Across EVM Chains"
  );
  assert.equal(
    correctContentText("payment verification achieves **99.99% composite availability** even if an entire upstream RPC vendor goes dark"),
    "payment verification stays available even if an entire upstream RPC vendor goes dark"
  );
  // A worked calculation in a guide is arithmetic, not a claim about the service.
  const maths = "`1 - (0.005 * 0.005) = 99.9975%` availability (~13 minutes/year)";
  assert.equal(correctContentText(maths), maths);
  // Unrelated numbers that happen to contain the digits.
  const float = "`35.855 * 1e6` evaluates to `35854999.99999999`";
  assert.equal(correctContentText(float), float);
});

test("keeps links to the EURC and ETH pages, which exist", () => {
  const untouched = [
    "onto Layer-2 [USDC](/accept/usdc) and [EURC](/accept/eurc). Contrary",
    "how **[EURC](/accept/eurc) (Euro Coin)** and [ETH](/accept/eth) work",
    "If you also accept ETH via /accept/eth, sweeping ETH into USDC on the same day locks your USD cost basis immediately.",
  ];
  for (const text of untouched) assert.equal(correctContentText(text), text);
  const links = JSON.stringify([
    { label: "Accept USDT Payments", href: "/accept/usdt" },
    { label: "Accept EURC Payments", href: "/accept/eurc" },
    { label: "Accept ETH Payments", href: "/accept/eth" },
  ]);
  assert.deepEqual(correctContentRow({ id: "guide_2", related_links_json: links }), []);
});

test("applying the rules twice changes nothing more", () => {
  const samples = [
    "Sub-millisecond (`<1ms`) automated screening against `<1ms` OFAC lists, an unstoppable, audited Solidity router",
    "**Technically impossible** — tokens sit in merchant's own wallet",
    "PayvifyRouter.sol is non-upgradeable and holds zero token balances between blocks, removing omnibus hot-wallet honeypot risk.",
  ];
  for (const sample of samples) {
    const once = correctContentText(sample);
    assert.notEqual(once, sample);
    assert.equal(correctContentText(once), once);
  }
});

test("corrects text inside JSON columns and keeps them valid", () => {
  const faq = JSON.stringify([
    {
      question: "Why isn't paying for one premium RPC provider enough for 99.99% payment uptime?",
      answer: "Payments undergo <1ms automated sanctions/exploit screening, see [EURC](/accept/eurc).",
    },
  ]);
  const changes = correctContentRow({
    id: "blog_1",
    slug: "why-single-rpc-achieving-99.99%-<1ms ",
    faq_json: faq,
    title: "Unchanged title",
    reading_time_min: 12,
  });
  assert.equal(changes.length, 1);
  assert.equal(changes[0].column, "faq_json");
  const parsed = JSON.parse(changes[0].corrected) as Array<{ question: string; answer: string }>;
  assert.equal(parsed[0].question, "Why isn't paying for one premium RPC provider enough to keep payment verification available?");
  assert.equal(parsed[0].answer, "Payments undergo automated sanctions/exploit screening, see [EURC](/accept/eurc).");
});

test("never rewrites identifiers, addresses of pages or citations", () => {
  const changes = correctContentRow({
    id: "<1ms audited",
    slug: "an unstoppable, audited Solidity router",
    canonical_url: "https://example.org/[EURC](/accept/eurc)",
    sources_json: JSON.stringify([{ label: "<1ms screening", url: "https://example.org" }]),
    published_at: "<1ms ",
  });
  assert.deepEqual(changes, []);
});

test("replaces testnet instructions with a small real payment", () => {
  assert.equal(
    correctContentText("Yes. Base Sepolia Testnet is enabled out of the box on every Payvify account, complete with a 1-click local payment simulator so engineering teams can verify HMAC-SHA256 webhook fulfillment in minutes before flipping store invoices to Base, Polygon, Arbitrum, or BNB Chain mainnet."),
    "Yes. Create a $1 invoice and pay it yourself with USDC on Base or Solana, where the network fee is under a cent, so engineering teams can verify HMAC-SHA256 webhook fulfillment in minutes before sending invoices to customers."
  );
  // Inside a JSON column the quotes are escaped; the result must still parse.
  const steps = JSON.stringify([{ body_markdown: 'Trigger `POST /api/checkout/crypto` with `network: "base_sepolia"` and `amount: 12.50`.' }]);
  const fixed = correctContentRow({ id: "g1", steps_json: steps });
  assert.equal(fixed.length, 1);
  assert.equal(JSON.parse(fixed[0].corrected)[0].body_markdown, "Trigger `POST /api/checkout/crypto` with network base and an amount of 1.00.");
  assert.ok(!correctContentText("the $50.00 test payment appears in your Net Income Ledger").includes("$$"), "a literal dollar sign is written once");
});

test("keeps accurate technical mentions of the testnet", () => {
  const untouched = [
    "An attacker claims free faucet USDC on Base Sepolia, sends 1,000 testnet USDC to your address",
    "| **Testnet-to-Mainnet Spoof** | Pays on Base Sepolia for a Base Mainnet order |",
    "every EVM chain (`base`, `polygon`, `arbitrum`, `bsc`, `base_sepolia`) as a self-healing priority pool",
  ];
  for (const text of untouched) assert.equal(correctContentText(text), text);
});

// --- WooCommerce plugin 2.0, webhook field names, network counts ------------
// Each case is the stored wording (seed text after the earlier rules) and what
// the rule turns it into. One case per rule of PLUGIN_AND_API_RULES.
const PLUGIN_AND_API_CASES: Array<[string, string]> = [
  [
    "Binding both the Payvify invoice_id and WooCommerce wc_order_key inside signed JSON metadata prevents cross-site or replay spoofing of order completions.",
    "Each order stores its Payvify invoice_id, and a webhook is accepted only when its signed invoice_id, timestamp and amount match that order, which stops spoofed or replayed order completions.",
  ],
  [
    "Download and Install the Single-File payvify-woocommerce.php Plugin",
    "Download and Install the Payvify for WooCommerce Plugin",
  ],
  [
    "Visit [`/docs/woocommerce`](/docs/woocommerce) and click **Download payvify-woocommerce.php** (served directly from `/api/docs/woocommerce-plugin`). You have two",
    "Visit [`/docs/woocommerce`](/docs/woocommerce) and click **Download the plugin (.zip)**. You have two",
  ],
  [
    "1. **ZIP Upload via WP-Admin:** Compress `payvify-woocommerce.php` into `payvify-woocommerce.zip`, open **WordPress Admin -> Plugins -> Add New Plugin -> Upload Plugin**, upload the archive",
    "1. **ZIP Upload via WP-Admin:** Open **WordPress Admin -> Plugins -> Add New Plugin -> Upload Plugin**, upload the archive",
  ],
  [
    "**Direct SFTP / SSH Placement:** Create folder `wp-content/plugins/payvify-woocommerce/`, place `payvify-woocommerce.php` inside it with standard `0644` file permissions",
    "**Direct SFTP / SSH Placement:** Download the single file `payvify-woocommerce.php` from the same page, create folder `wp-content/plugins/payvify-woocommerce/` and place the file there with standard `0644` file permissions",
  ],
  [
    "and activate **Payvify Non-Custodial Crypto Gateway** in your Plugins list.",
    "and activate **Payvify for WooCommerce** in your Plugins list.",
  ],
  [
    "Open WooCommerce -> Settings -> Payments and verify 'Payvify USDC / USDT (Non-Custodial)' appears as an available payment method.",
    "Open WooCommerce -> Settings -> Payments and verify that Payvify appears as an available payment method.",
  ],
  [
    "Configure Gateway Endpoint, API Key, HMAC Secret, and Default Network",
    "Configure the API Key, Webhook Secret, and Coins Offered",
  ],
  ["- **Enable/Disable:** Check **Enable Payvify Stablecoin Checkout**.", "- **Enabled:** Tick the box to offer Payvify at checkout."],
  [
    "- **Checkout Title:** `Pay with USDC or USDT (Instant, Zero FX Fee)`.",
    "- **Title shown at checkout:** Keep `Pay with crypto` or write your own.",
  ],
  ["- **Payvify Gateway Base URL:** `https://payvify.io`.", "- **Payvify URL:** Keep `https://payvify.io`."],
  ["- **Merchant Store API Key:** Paste your `pvf_live_...` key.", "- **API key:** Paste your `pvf_live_...` key."],
  ["- **Webhook HMAC Secret:** Paste your `whsec_...` secret.", "- **Webhook secret:** Paste your `whsec_...` secret."],
  [
    "- **Default Network & Currency:** Start with `base` + `USDC` and a $1 test order for your initial end-to-end verification before opening checkout to customers.",
    "- **Coins offered:** Keep **Customer chooses on the Payvify payment page** to offer every coin your store has a payout address for, or choose a single network and coin such as USDC on Base.",
  ],
  [
    "Also copy the auto-generated **WooCommerce Callback URL** displayed on that settings screen (formatted as `https://yourstore.com/?wc-api=wc_gateway_payvify`) and paste it into your store's **Callback URL** field inside Payvify `/dashboard`.",
    "The read-only **Webhook URL** on that screen (`https://yourstore.com/?wc-api=wc_payvify_gateway`) is sent with every invoice, so there is nothing to paste into Payvify; allow it in your firewall. Then click **Test connection**: it should report that the API key is valid.",
  ],
  [
    "Save settings in both WooCommerce and Payvify /dashboard, then open your WooCommerce checkout page",
    "Save the settings, then open your WooCommerce checkout page",
  ],
  [
    "Place a Sandbox Test Order and Trigger Simulated HMAC Fulfillment",
    "Place a $1 Test Order and Pay It From Your Wallet",
  ],
  [
    "proceed to Checkout, choose **Pay with USDC or USDT**, and click **Place Order**.",
    "proceed to Checkout, choose **Pay with crypto**, and click **Place Order**.",
  ],
  [
    "request containing the order total, `order_id`, `wc_order_key`, `callback_url`, and `success_url` (your WooCommerce order-received page), sets the order",
    "request containing the order total and its currency (USD or EUR), `order_id`, `callback_url`, and `success_url` (your WooCommerce order-received page), sets the order",
  ],
  ["Switch Default Network to Base or Polygon Mainnet for Live Revenue", "Check the Coins You Offer and Go Live"],
  [
    "return to **WooCommerce -> Settings -> Payments -> Payvify**, confirm Default Network is `base` (Base Mainnet) or `polygon` (Polygon Mainnet), and save.",
    "return to **WooCommerce -> Settings -> Payments -> Payvify**, check that **Coins offered** is set the way you want (the customer chooses by default), and save.",
  ],
  [
    "| **Webhook `invoice.paid`** | `hash_equals()` HMAC + `wc_order_key` match |",
    "| **Webhook `invoice.paid`** | `hash_equals()` HMAC + invoice id, timestamp and amount match |",
  ],
  [
    "In this guide, we examine the complete end-to-end architecture of the official `payvify-woocommerce.php` plugin",
    "In this guide, we walk through an end-to-end architecture modelled on the official `payvify-woocommerce.php` plugin",
  ],
  [
    "If your store prices products in EUR, GBP, or CAD, ensure your pricing layer converts the order total to USD equivalent prior to calling `POST /api/v1/invoices`, and record",
    "A store priced in EUR can send its euro totals as they are (`amount_currency` EUR), and a customer paying in EURC then sends exactly that many EURC. If your store prices products in GBP, CAD or another currency, convert the order total to USD or EUR before calling `POST /api/v1/invoices`, and record",
  ],
  [
    "Parse decimal strings using `viem`'s `parseUnits(payload.amount_usd, 2)` for integer cents",
    "Parse decimal strings using `viem`'s `parseUnits(String(payload.base_amount), 2)` for integer cents",
  ],
  [
    "If inspecting `pay_amount_units` in custom analytics scripts, pass the string directly into `BigInt(payload.pay_amount_units)`.",
    "To work in base units in custom analytics scripts, pass the `pay_amount` string to `parseUnits(payload.pay_amount, decimals)` with the token's decimals.",
  ],
  [
    'Python\'s native arbitrary-precision `int` handles 256-bit `uint256` integers (`int(payload["pay_amount_units"])`) without overflow.',
    "Python's native arbitrary-precision `int` handles 256-bit `uint256` integers without overflow, so scaling the `Decimal` of `pay_amount` by the token's decimals gives exact base units.",
  ],
  [
    "While Payvify supports all four production mainnets simultaneously, choosing a smart default",
    // The count follows the networks switched on in the super admin ("nine" with all on).
    "While Payvify accepts payments on all {{network_count,word}} of its networks at the same time, choosing a smart default",
  ],
  [
    "benchmarks real-world payment execution parameters across all four production mainnets supported natively in Payvify's [canonical token whitelist](/security):",
    "benchmarks real-world payment execution parameters across the four EVM mainnets in Payvify's [canonical token whitelist](/security):",
  ],
  [
    "Simulate On-Chain Finality and Inspect the 3-Stage Verification Bar",
    "Pay the $1 Invoice and Watch the 3-Stage Verification Bar",
  ],
  ["- Add an optional Service Memo such as `UI Design Milestone #1 (Sandbox Test)`.", "- Add an optional Service Memo such as `UI Design Milestone #1 (Test Payment)`."],
  [
    "Because `PayvifyRouter.sol` pushes `99.5%` of every settled [USDC](/accept/usdc), [USDT](/accept/usdt), or [EURC](/accept/eurc) invoice directly into your designated destination address",
    "Because `PayvifyRouter.sol` pushes `99.5%` of every settled [USDC](/accept/usdc) or [USDT](/accept/usdt) invoice, and of [EURC](/accept/eurc) once the router lists it, directly into your designated destination address",
  ],
  [
    "2. Settle directly in **[Circle EURC](/accept/eurc)** on Base Mainnet via `PayvifyRouter`, preserving exact 1:1 Euro parity from client treasury to your wallet.",
    "2. Settle directly in **[Circle EURC](/accept/eurc)** on Base Mainnet, through `PayvifyRouter` once it lists EURC (until then the full amount reaches you and the fee goes on your fee balance), preserving exact 1:1 Euro parity from client treasury to your wallet.",
  ],
  [
    "Allowlist incoming `POST` requests to URI path/query `*wc-api=wc_gateway_payvify*` without JavaScript Managed Challenges",
    "Allowlist incoming `POST` requests to URI path/query `*wc-api=wc_payvify_gateway*` without JavaScript Managed Challenges",
  ],
];

test("brings the stored WooCommerce, webhook and network text up to date, one case per rule", () => {
  assert.equal(PLUGIN_AND_API_CASES.length, PLUGIN_AND_API_RULES.length, "every rule has a case");
  for (const [before, after] of PLUGIN_AND_API_CASES) {
    const once = correctContentText(before);
    assert.equal(once, after);
    assert.equal(correctContentText(once), once, `not idempotent: ${after.slice(0, 60)}`);
  }
  // Each case is matched by its own rule.
  PLUGIN_AND_API_RULES.forEach((rule, i) => {
    rule.pattern.lastIndex = 0;
    assert.ok(rule.pattern.test(PLUGIN_AND_API_CASES[i][0]), `rule ${i} does not match its case`);
    rule.pattern.lastIndex = 0;
  });
});

test("the earlier testnet rules and the plugin rules work in sequence on seed wording", () => {
  // Seed text, before any rule: the testnet rule writes the sentence the plugin rule then rewrites.
  assert.equal(
    correctContentText(
      "- **Default Network & Currency:** Start with `base_sepolia` + `USDC` for your initial end-to-end verification test before switching to `base` or `polygon` for production customers."
    ),
    "- **Coins offered:** Keep **Customer chooses on the Payvify payment page** to offer every coin your store has a payout address for, or choose a single network and coin such as USDC on Base."
  );
  assert.equal(
    correctContentText(
      "return to **WooCommerce -> Settings -> Payments -> Payvify**, change Default Network from `base_sepolia` to `base` (Base Mainnet) or `polygon` (Polygon Mainnet), and save."
    ),
    "return to **WooCommerce -> Settings -> Payments -> Payvify**, check that **Coins offered** is set the way you want (the customer chooses by default), and save."
  );
  assert.equal(
    correctContentText("- **Payvify Gateway Base URL:** `https://payvify.io` in production (or `http://localhost:3000` when running WordPress + Payvify locally on the same machine)."),
    "- **Payvify URL:** Keep `https://payvify.io`."
  );
});

test("fixes the webhook address everywhere and leaves the PHP class name alone", () => {
  assert.equal(
    correctContentText("Can a malicious user fake a POST request to /?wc-api=wc_gateway_payvify to mark their order paid?"),
    "Can a malicious user fake a POST request to /?wc-api=wc_payvify_gateway to mark their order paid?"
  );
  const className = "Invoice creation always executes server-side inside `WC_Gateway_Payvify::process_payment($order_id)`";
  assert.equal(correctContentText(className), className);
  const already = "header to `https://yourstore.com/?wc-api=wc_payvify_gateway`.";
  assert.equal(correctContentText(already), already);
});

test("the WooCommerce guide steps stay valid JSON after the rules", () => {
  const steps = JSON.stringify([
    {
      step_number: 3,
      title: "Configure Gateway Endpoint, API Key, HMAC Secret, and Default Network",
      body_markdown:
        "Click **Manage** beside Payvify:\n- **Enable/Disable:** Check **Enable Payvify Stablecoin Checkout**.\n- **Checkout Title:** `Pay with USDC or USDT (Instant, Zero FX Fee)`.\n\nAlso copy the auto-generated **WooCommerce Callback URL** displayed on that settings screen (formatted as `https://yourstore.com/?wc-api=wc_gateway_payvify`) and paste it into your store's **Callback URL** field inside Payvify `/dashboard`.",
      verification: "Save settings in both WooCommerce and Payvify /dashboard, then open your checkout as a guest.",
    },
    { step_number: 4, title: "Place a Sandbox Test Order and Trigger Simulated HMAC Fulfillment", body_markdown: "x", verification: "y" },
  ]);
  const [change] = correctContentRow({ id: "gde_t2_06_woocommerce_setup", steps_json: steps });
  const parsed = JSON.parse(change.corrected) as Array<{ title: string; body_markdown: string; verification: string }>;
  assert.equal(parsed[0].title, "Configure the API Key, Webhook Secret, and Coins Offered");
  assert.ok(parsed[0].body_markdown.includes("- **Enabled:** Tick the box to offer Payvify at checkout.\n- **Title shown at checkout:**"));
  assert.ok(parsed[0].body_markdown.includes("?wc-api=wc_payvify_gateway"));
  assert.ok(!parsed[0].body_markdown.includes("wc_gateway_payvify"));
  assert.equal(parsed[0].verification, "Save the settings, then open your checkout as a guest.");
  assert.equal(parsed[1].title, "Place a $1 Test Order and Pay It From Your Wallet");
});

test("no rule writes a double quote, backslash or line break, and every literal $ is written $$", () => {
  for (const rule of [...TESTNET_RULES, ...PLUGIN_AND_API_RULES, ...PROFILE_AND_COUNT_RULES, ...FEE_LIMIT_RULES]) {
    assert.ok(!/["\\\n]/.test(rule.replacement), `replacement would break a JSON column: ${rule.replacement.slice(0, 60)}`);
    assert.ok(!rule.replacement.replace(/\$\$/g, "").includes("$"), `a lone $ in: ${rule.replacement.slice(0, 60)}`);
  }
  assert.equal(correctContentText("tested on Base Sepolia and live on Base"), "tested with a $1 payment and live on Base");
});

test("the seed files already carry the corrected wording", () => {
  const texts: string[] = [];
  const collect = (value: unknown): void => {
    if (typeof value === "string") texts.push(value);
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object") Object.values(value).forEach(collect);
  };
  for (const list of [
    SEED_ARTICLES_PART_1,
    SEED_ARTICLES_PART_2,
    SEED_BLOG_LOT_1,
    SEED_BLOG_LOT_2,
    SEED_BLOG_LOT_3,
    SEED_GUIDES_TRACK_1,
    SEED_GUIDES_TRACK_2,
    SEED_GUIDES_TRACK_3,
    SEED_GUIDES_TRACK_4,
  ]) {
    collect(list);
  }
  const outdated = [
    /wc_gateway_payvify/,
    /payload\.amount_usd/,
    /payload\.pay_amount_units/,
    /payload\["pay_amount_units"\]/,
    /Download payvify-woocommerce\.php\*\*/,
    /Compress `payvify-woocommerce\.php`/,
    /Default Network & Currency/,
    /WooCommerce Callback URL/,
    /wc_order_key`, `callback_url`/,
    /four production mainnets/,
    /prices products in EUR, GBP, or CAD/,
  ];
  for (const text of texts) {
    for (const rx of outdated) assert.ok(!rx.test(text), `seed text still has ${rx}: ${text.slice(0, 80)}`);
  }
  // And the rules have nothing left to change in the parts this round rewrote.
  const wooGuide = SEED_GUIDES_TRACK_2.find((g) => g.slug === "woocommerce-non-custodial-crypto-checkout-setup");
  assert.ok(wooGuide);
  const steps = JSON.stringify(wooGuide.steps);
  assert.equal(correctContentText(steps).includes("Coins offered"), true);
  for (const rule of PLUGIN_AND_API_RULES) {
    rule.pattern.lastIndex = 0;
    assert.ok(!rule.pattern.test(steps), `a plugin rule still matches the seed guide: ${rule.pattern}`);
    rule.pattern.lastIndex = 0;
  }
});

// --- Public payment page, invoice link labels, content counts ----------------
// Stored wording (seed text after the earlier rules) and what each rule of
// PROFILE_AND_COUNT_RULES turns it into, one case per rule, in rule order.
const PROFILE_AND_COUNT_CASES: Array<[string, string]> = [
  [
    "Visitors land on a fast, high-trust dark-mode checkout widget bearing your handle, custom services bio, **Direct Non-Custodial Settlement (0.5% Fee)** badge, network selector, and optional client reference note.",
    "Visitors land on a fast, high-trust dark-mode checkout widget bearing your handle, custom services bio, a **Paid straight to their own wallet** badge, amount and currency fields, a coin selector, and an optional client reference note.",
  ],
  [
    "1. Choose a preset quick-amount pill or type a custom USD value (minimum $0.50).",
    "1. Pick a suggested amount or type your own under **Amount**, and choose USD or EUR under **Currency**.",
  ],
  [
    "2. Select preferred token (`USDC` or `USDT`) and settlement chain (`Base`, `Polygon`, `Arbitrum` or `BNB Smart Chain`).",
    "2. Under **Coin**, keep **Any coin (choose on the next page)** or pick one of the coins your store accepts, such as USDC on Base.",
  ],
  [
    "3. Fill in the **Invoice Reference or Client Note** field (e.g., `Sponsor Banner — December Newsletter (@acme_dev)`).",
    "3. Fill in the **Invoice Reference or Client Note (Optional)** field (e.g., `Sponsor Banner — December Newsletter (@acme_dev)`).",
  ],
  [
    "4. Click **Proceed to Instant Crypto Checkout**, which provisions a dedicated invoice via `POST /api/public/pay/[username]` (protected by IP rate limiting) and launches `/pay/[invoice_id]`.",
    "4. Click **Proceed to Instant Crypto Checkout**. Payvify creates the invoice through `POST /api/public/pay/[username]` (rate limited per IP address). With **Any coin** the visitor goes on to `/pay/[invoice_id]` to choose the coin; with a coin picked, the payment details open on the same page.",
  ],
  [
    "Inside `/dashboard` (**Freelancer Mode**), open the **10-Second Payment Link & PDF QR Generator**:",
    "Inside `/dashboard` (**Freelancer Mode**), open the **Invoice link and QR code** card:",
  ],
  ["Inside the **10-Second Payment Link Generator** card:", "Inside the **Invoice link and QR code** card:"],
  [
    "Yes. Inside /dashboard (Freelancer No-Code Mode), the 10-Second Payment Link & PDF QR Generator creates a fixed-amount or client-entered invoice",
    "Yes. Inside /dashboard (Freelancer No-Code Mode), the Invoice link and QR code card creates a fixed-amount or client-entered invoice",
  ],
  ["- Click **Create Payment Link & QR**.", "- Click **Create invoice link**."],
  [
    "hardening a seven-figure multi-chain enterprise treasury, Payvify's complete **20-Guide Operational Academy** ([/guides](/guides)) and",
    "hardening a seven-figure multi-chain enterprise treasury, Payvify's **Operational Guide Academy** ([/guides](/guides)) and",
  ],
  ["## Your Complete 60-Piece Implementation Roadmap on Payvify", "## Your Implementation Roadmap on Payvify"],
];

test("brings the public page guide, the invoice link labels and the content counts up to date, one case per rule", () => {
  assert.equal(PROFILE_AND_COUNT_CASES.length, PROFILE_AND_COUNT_RULES.length, "every rule has a case");
  for (const [before, after] of PROFILE_AND_COUNT_CASES) {
    const once = correctContentText(before);
    assert.equal(once, after);
    assert.equal(correctContentText(once), once, `not idempotent: ${after.slice(0, 60)}`);
  }
  PROFILE_AND_COUNT_RULES.forEach((rule, i) => {
    rule.pattern.lastIndex = 0;
    assert.ok(rule.pattern.test(PROFILE_AND_COUNT_CASES[i][0]), `rule ${i} does not match its case`);
    rule.pattern.lastIndex = 0;
  });
});

// The step as it was seeded, before any rule ran (Base Sepolia still listed).
const SEEDED_PROFILE_STEP = [
  "On your live `/@username` page, test the exact experience a client or sponsor sees:",
  "1. Choose a preset quick-amount pill or type a custom USD value (minimum $0.50).",
  "2. Select preferred token (`USDC` or `USDT`) and settlement chain (`Base`, `Polygon`, `Arbitrum`, `BNB Smart Chain`, or `Base Sepolia`).",
  "3. Fill in the **Invoice Reference or Client Note** field (e.g., `Sponsor Banner — December Newsletter (@acme_dev)`).",
  "4. Click **Proceed to Instant Crypto Checkout**, which provisions a dedicated invoice via `POST /api/public/pay/[username]` (protected by IP rate limiting) and launches `/pay/[invoice_id]`.",
].join("\n");

test("the stored public page step becomes the seed's step, as text and inside steps_json", () => {
  const guide = SEED_GUIDES_TRACK_2.find((g) => g.slug === "public-payment-profile-and-open-amount-links");
  assert.ok(guide);
  const step = guide.steps.find((s) => s.title === "Test the Visitor Checkout Flow With a Reference Note");
  assert.ok(step);
  // Rules in sequence: the testnet rule drops Base Sepolia, then the page rules rewrite the step.
  assert.equal(correctContentText(SEEDED_PROFILE_STEP), step.body_markdown);
  assert.ok(!/Base Sepolia|USDT`\) and settlement chain/.test(step.body_markdown));

  const stored = JSON.stringify([{ step_number: 2, title: step.title, body_markdown: SEEDED_PROFILE_STEP, verification: step.verification }]);
  const [change] = correctContentRow({ id: guide.id, steps_json: stored });
  assert.equal(change.column, "steps_json");
  assert.equal((JSON.parse(change.corrected) as Array<{ body_markdown: string }>)[0].body_markdown, step.body_markdown);

  // The introduction names the badge and fields the page shows.
  assert.ok(guide.intro_markdown.includes(PROFILE_AND_COUNT_CASES[0][1]));
});

test("the guides quote labels the public page and the dashboard really show", () => {
  const page = readFileSync(join(__dirname, "..", "src", "components", "PublicProfileClient.tsx"), "utf8");
  for (const label of ["Any coin (choose on the next page)", "Paid straight to their own wallet", "Amount", "Currency", "Coin"]) {
    assert.ok(page.includes(label), `PublicProfileClient no longer shows "${label}"`);
  }
  assert.equal(en.publicProfile.noteLabel, "Invoice Reference or Client Note (Optional)");
  assert.equal(en.publicProfile.payNowBtn, "Proceed to Instant Crypto Checkout");
  assert.equal(en.dashboard.quickGeneratorTitle, "Invoice link and QR code");
  assert.equal(en.dashboard.createPaymentLinkBtn, "Create invoice link");
  assert.equal(en.dashboard.downloadQrPngBtn, "Download QR for PDF Invoice");
});

test("the seeded guides already carry the new labels and no rule of this group matches them", () => {
  const guides = JSON.stringify([SEED_GUIDES_TRACK_1, SEED_GUIDES_TRACK_2, SEED_GUIDES_TRACK_3, SEED_GUIDES_TRACK_4]);
  for (const rule of PROFILE_AND_COUNT_RULES) {
    rule.pattern.lastIndex = 0;
    assert.ok(!rule.pattern.test(guides), `a rule still matches the seeded guides: ${rule.pattern}`);
    rule.pattern.lastIndex = 0;
  }
  assert.ok(!/10-Second Payment Link|Create Payment Link & QR|20-Guide/.test(guides));
  // The blog seed still has the old wording; the rules correct it once it is stored.
  const blog = JSON.stringify(SEED_BLOG_LOT_3);
  const corrected = correctContentText(blog);
  assert.ok(!/10-Second Payment Link|Create Payment Link & QR|20-Guide|60-Piece/.test(corrected));
  assert.doesNotThrow(() => JSON.parse(corrected));
});

// --- The fee balance limit follows the super admin setting --------------------
// Stored wording (the calendar articles and guide as they were inserted) and
// what each rule of FEE_LIMIT_RULES turns it into, one case per rule, in rule
// order. Pages then replace the tokens with the current values.
const FEE_LIMIT_CASES: Array<[string, string]> = [
  [
    "A plain TRON transfer pays one recipient, so the whole payment goes to you and 0.5% is added to your fee balance: a $200 order adds $1. When the balance reaches $5, which takes $1,000 of such payments, TRON payments pause, together with Bitcoin, Litecoin, Dogecoin and native ETH, POL and BNB, until you pay the balance in USDC or USDT from the dashboard.",
    "A plain TRON transfer pays one recipient, so the whole payment goes to you and 0.5% is added to your fee balance: a $200 order adds $1. When the balance reaches {{fee_limit}}, which takes {{fee_limit_sales}} of such payments, TRON payments pause, together with Bitcoin, Litecoin, Dogecoin and native ETH, POL and BNB, until you pay the balance in USDC or USDT from the dashboard.",
  ],
  [
    "The payment goes in full to your address and 0.5% of it is added to your Payvify fee balance. When the balance reaches $5, TRON payments and the other fee-balance methods pause until you pay it in USDC or USDT from the dashboard.",
    "The payment goes in full to your address and 0.5% of it is added to your Payvify fee balance. When the balance reaches {{fee_limit}}, TRON payments and the other fee-balance methods pause until you pay it in USDC or USDT from the dashboard.",
  ],
  [
    "On Bitcoin, Litecoin, Dogecoin and TRON, and for ETH, POL and BNB sent as native coins, the full payment reaches you and the 0.5% is added to your fee balance. When that balance reaches $5, those methods pause until you pay it in USDC or USDT from the dashboard.",
    "On Bitcoin, Litecoin, Dogecoin and TRON, and for ETH, POL and BNB sent as native coins, the full payment reaches you and the 0.5% is added to your fee balance. When that balance reaches {{fee_limit}}, those methods pause until you pay it in USDC or USDT from the dashboard.",
  ],
  [
    "$5 is the fee on $1,000 of such payments, so a busy platform should settle it on a routine.",
    "{{fee_limit}} is the fee on {{fee_limit_sales}} of such payments, so a busy platform should settle it on a routine.",
  ],
  [
    "the 0.5% fee is added to your fee balance. When it reaches $5, those methods pause until you pay it in USDC or USDT from the dashboard, and they come back once that payment confirms.",
    "the 0.5% fee is added to your fee balance. When it reaches {{fee_limit}}, those methods pause until you pay it in USDC or USDT from the dashboard, and they come back once that payment confirms.",
  ],
  [
    "Four $250 tickets paid in Bitcoin are enough to reach $5. USDC and USDT on the router networks, and all Solana payments, take the fee in the same transaction and keep working.",
    "Selling {{fee_limit_sales}} of tickets for Bitcoin is enough to reach {{fee_limit}}. USDC and USDT on the router networks, and all Solana payments, take the fee in the same transaction and keep working.",
  ],
  [
    "- **USDT on TRON**, if your clients hold it there. The whole payment reaches you and the 0.5% goes to your fee balance. Once it reaches $5, TRON, Bitcoin, Litecoin, Dogecoin and native ETH, POL and BNB payments pause until you pay it in USDC or USDT from the dashboard. One $2,000 sale adds $10, so settle after each large payment; router and Solana payments keep working.",
    // The last rule rewrites the advice in the same paragraph.
    "- **USDT on TRON**, if your clients hold it there. The whole payment reaches you and the 0.5% goes to your fee balance. Once it reaches {{fee_limit}}, TRON, Bitcoin, Litecoin, Dogecoin and native ETH, POL and BNB payments pause until you pay it in USDC or USDT from the dashboard. One $2,000 sale adds $10, and {{fee_limit_sales}} of such payments is enough to reach {{fee_limit}}, so pay the fee balance as it builds up; router and Solana payments keep working.",
  ],
  [
    "- **TRON, Bitcoin, Litecoin, Dogecoin and native ETH, POL or BNB.** The whole payment reaches you and the 0.5% goes on your fee balance. At $5, these methods pause until you pay that balance in USDC or USDT from the dashboard; router and Solana payments keep working.",
    "- **TRON, Bitcoin, Litecoin, Dogecoin and native ETH, POL or BNB.** The whole payment reaches you and the 0.5% goes on your fee balance. At {{fee_limit}}, these methods pause until you pay that balance in USDC or USDT from the dashboard; router and Solana payments keep working.",
  ],
  [
    "The whole TRON payment lands in your own address and 0.5% is added to your fee balance; at $5, TRON payments pause until you pay the balance in USDC or USDT, while router and Solana payments keep working.",
    "The whole TRON payment lands in your own address and 0.5% is added to your fee balance; at {{fee_limit}}, TRON payments pause until you pay the balance in USDC or USDT, while router and Solana payments keep working.",
  ],
  [
    "the full amount goes to your wallet and 0.5% is added to a fee balance that pauses these methods at $5 until you pay it in USDC or USDT.",
    "the full amount goes to your wallet and 0.5% is added to a fee balance that pauses these methods at {{fee_limit}} until you pay it in USDC or USDT.",
  ],
  [
    "Two limits matter: the page address stays on payvify.io, and branding pauses while the fee balance sits at its $5 limit, until you pay it in USDC or USDT from the dashboard.",
    "Two limits matter: the page address stays on payvify.io, and branding pauses while the fee balance sits at its {{fee_limit}} limit, until you pay it in USDC or USDT from the dashboard.",
  ],
  [
    // The fee one sale adds is true at any limit and stays.
    "- **The fee balance has a $5 limit.** It collects the white-label surcharge, plus the 0.5% on Bitcoin, Litecoin, Dogecoin and TRON payments and on ETH, POL and BNB sent as native coins. At 0.5%, every $1,000 of white-label payments adds $5.",
    "- **The fee balance has {{fee_limit,a}} limit.** It collects the white-label surcharge, plus the 0.5% on Bitcoin, Litecoin, Dogecoin and TRON payments and on ETH, POL and BNB sent as native coins. At 0.5%, every $1,000 of white-label payments adds $5.",
  ],
  [
    "Payments on Bitcoin, Litecoin, Dogecoin and TRON, and ETH, POL and BNB sent as native coins, add the 0.5% fee to your fee balance, and those methods pause when it reaches $5 until you pay it in USDC or USDT.",
    "Payments on Bitcoin, Litecoin, Dogecoin and TRON, and ETH, POL and BNB sent as native coins, add the 0.5% fee to your fee balance, and those methods pause when it reaches {{fee_limit}} until you pay it in USDC or USDT.",
  ],
  [
    // Advice that only followed from a $5 limit; the fee one payment adds stays.
    "- **USDT on TRON** if clients already hold it there. The whole payment reaches you and the 0.5% goes to your fee balance. Once it reaches $5, TRON, Bitcoin, Litecoin, Dogecoin and native ETH, POL and BNB payments pause until you pay it in USDC or USDT from the dashboard. A $9,000 balance adds $45, so settle after each large payment; router and Solana payments keep working.",
    "- **USDT on TRON** if clients already hold it there. The whole payment reaches you and the 0.5% goes to your fee balance. Once it reaches {{fee_limit}}, TRON, Bitcoin, Litecoin, Dogecoin and native ETH, POL and BNB payments pause until you pay it in USDC or USDT from the dashboard. A $9,000 balance adds $45, and {{fee_limit_sales}} of such payments is enough to reach {{fee_limit}}, so pay the fee balance as it builds up; router and Solana payments keep working.",
  ],
];

test("the stored fee balance limit becomes a settings token, one case per rule", () => {
  assert.equal(FEE_LIMIT_CASES.length, FEE_LIMIT_RULES.length, "every rule has a case");
  for (const [before, after] of FEE_LIMIT_CASES) {
    const once = correctContentText(before);
    assert.equal(once, after);
    assert.equal(correctContentText(once), once, `not idempotent: ${after.slice(0, 60)}`);
  }
  FEE_LIMIT_RULES.forEach((rule, i) => {
    rule.pattern.lastIndex = 0;
    assert.ok(rule.pattern.test(FEE_LIMIT_CASES[i][0]), `rule ${i} does not match its case`);
    rule.pattern.lastIndex = 0;
  });
  // Rendered with the owner's setting, the corrected text states $150 and the
  // $30,000 of sales it takes at 0.5%; with the defaults it reads as before.
  const live = { feeLimitUsd: 150, feePercent: 0.5 };
  assert.match(applySettingsText(FEE_LIMIT_CASES[0][1], live), /reaches \$150, which takes \$30,000 of such payments,/);
  assert.equal(applySettingsText(FEE_LIMIT_CASES[3][1], live).startsWith("$150 is the fee on $30,000 of such payments"), true);
  assert.equal(applySettingsText(FEE_LIMIT_CASES[0][1]), FEE_LIMIT_CASES[0][0]);
  assert.equal(applySettingsText(FEE_LIMIT_CASES[5][1], live).startsWith("Selling $30,000 of tickets for Bitcoin is enough to reach $150."), true);
  // The advice holds at any limit: the reader learns what reaches it.
  const advice = FEE_LIMIT_CASES[FEE_LIMIT_CASES.length - 1][1];
  assert.match(
    applySettingsText(advice, live),
    /A \$9,000 balance adds \$45, and \$30,000 of such payments is enough to reach \$150, so pay the fee balance as it builds up; router/
  );
  assert.match(applySettingsText(advice), /adds \$45, and \$1,000 of such payments is enough to reach \$5, so pay/);
  assert.match(applySettingsText(FEE_LIMIT_CASES[6][1], live), /One \$2,000 sale adds \$10, and \$30,000 of such payments is enough to reach \$150,/);
});

test("the limit rules match five dollars exactly, never $50, $5,000 or $5.50", () => {
  const untouched = [
    "When the balance reaches $5,000, the store is reviewed.",
    "When the balance reaches $50, nothing happens.",
    "When that balance reaches $5.50, it is paid.",
    "At $5.50, these methods pause",
    "Once it reaches $5,000, TRON, Bitcoin and the rest keep working.",
    "the fee balance sits at its $50 limit",
    // Prices, a fee a sale adds and amounts that are not the limit.
    "With Payvify the fee is 0.5% per payment, so a $5 order costs 2.5 cents.",
    "At 0.5%, every $1,000 of white-label payments adds $5.",
    "One $2,000 sale adds $10.",
    "A $9,000 balance adds $45.",
  ];
  for (const text of untouched) assert.equal(correctContentText(text), text);
  // Whitespace inside a phrase may differ, as with every other rule.
  assert.equal(correctContentText("When the balance  reaches\n$5, TRON pauses."), "When the balance reaches {{fee_limit}}, TRON pauses.");
});

test("the corrected fee limit text keeps JSON columns valid", () => {
  const faqs = JSON.stringify([
    {
      question: "What happens when my fee balance reaches its limit?",
      answer:
        "When the balance reaches $5, the payment page shows Payvify's standard branding again and the payment methods that depend on the balance pause.",
    },
  ]);
  const [change] = correctContentRow({ id: "blog_cal_03_white_label_checkout", faq_json: faqs });
  assert.equal(change.column, "faq_json");
  const parsed = JSON.parse(change.corrected) as Array<{ answer: string }>;
  assert.ok(parsed[0].answer.startsWith("When the balance reaches {{fee_limit}}, the payment page"));
  assert.ok(!JSON.parse(applySettingsText(change.corrected, { feeLimitUsd: 150, feePercent: 0.5 }))[0].answer.includes("{{"));
});

test("the marker version is the one that ships the fee limit rules and the settings tokens", () => {
  // The rules run once per marker; v2 made a deploy apply FEE_LIMIT_RULES, and
  // v3 the settings token step (content-settings-tokens.ts) after the rules.
  // Held at v2 for one deploy (see content-corrections.ts); the next one sets v3.
  assert.equal(CONTENT_CORRECTIONS_MARKER_KEY, "content_corrections_v2");
  const db = readFileSync(join(__dirname, "..", "src", "lib", "db.ts"), "utf8");
  // The bootstrap probe and the marker write use the constant, never a literal,
  // so the new key sends the next cold start through the full bootstrap once.
  assert.ok(!/content_corrections_v\d/.test(db), "db.ts names a marker version itself");
  assert.match(db, /MARKED_SCHEMA_MIGRATIONS\.map\(\(m\) => m\.key\),\s*CONTENT_CORRECTIONS_MARKER_KEY,/, "the probe waits for the marker");
  assert.match(db, /const contentCorrected = await applyStoredContentCorrections\(\);/, "the rules run");
  assert.match(
    db,
    /if \(contentCorrected && \(await applyContentSettingsTokens\(\)\)\.ok\) \{[\s\S]{0,300}\[CONTENT_CORRECTIONS_MARKER_KEY, new Date\(\)\.toISOString\(\)\]/,
    "the marker is written after the rules and the settings token step ran"
  );
});

/** Every string in a value, depth first. */
function allStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => allStrings(v, out));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => allStrings(v, out));
  return out;
}

/** The sentences of a text that state an amount of exactly five dollars. */
function fiveDollarSentences(text: string): string[] {
  const five = /\$5(?![0-9]|[.,][0-9])/;
  return text
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?])\s+/))
    .filter((sentence) => five.test(sentence));
}

// A sentence about the fee balance limit names the balance, its limit, the
// pause, reaching it or the fee it stands for.
const FEE_LIMIT_CONTEXT = /balance|limit|pause|reach|the fee on/i;

test("no seed or calendar text states the fee balance limit as a literal $5", () => {
  const texts = allStrings([
    SEED_ARTICLES_PART_1,
    SEED_ARTICLES_PART_2,
    SEED_BLOG_LOT_1,
    SEED_BLOG_LOT_2,
    SEED_BLOG_LOT_3,
    SEED_GUIDES_TRACK_1,
    SEED_GUIDES_TRACK_2,
    SEED_GUIDES_TRACK_3,
    SEED_GUIDES_TRACK_4,
    VERTICAL_ARTICLES,
    VERTICAL_GUIDES,
  ]);
  assert.ok(texts.length > 1000);
  let fiveDollarMentions = 0;
  for (const text of texts) {
    for (const sentence of fiveDollarSentences(text)) {
      fiveDollarMentions++;
      assert.ok(!FEE_LIMIT_CONTEXT.test(sentence), `states the fee balance limit as $5: ${sentence.slice(0, 160)}`);
    }
  }
  // Prices such as a $5 order remain, and the check does find the old wording.
  assert.ok(fiveDollarMentions > 0);
  for (const [before] of FEE_LIMIT_CASES) {
    assert.ok(fiveDollarSentences(before).some((s) => FEE_LIMIT_CONTEXT.test(s)), `the check misses: ${before.slice(0, 80)}`);
  }
});

test("the calendar modules carry the corrected wording, so fresh installs match production", () => {
  // A fresh install inserts the calendar after the corrections ran: the
  // modules must already hold what the rules make of the stored text.
  const texts = allStrings([VERTICAL_ARTICLES, VERTICAL_GUIDES]);
  for (const text of texts) assert.equal(correctContentText(text), text, `a rule still changes: ${text.slice(0, 80)}`);
  const all = texts.join("\n");
  assert.ok(all.includes("{{fee_limit}}") && all.includes("{{fee_limit_sales}}"));
  // Only valid settings tokens (settings-text.ts), and each renders without braces.
  for (const token of all.match(/\{\{[^}]*\}\}/g) ?? []) {
    assert.ok(parseSettingsToken(token), `unknown token ${token}`);
  }
  assert.ok(!applySettingsText(all, { feeLimitUsd: 150, feePercent: 0.5 }).includes("{{"));
  // The stored rows (JSON columns as db.ts writes them) need nothing either.
  for (const a of VERTICAL_ARTICLES) {
    const row = { id: a.id, content: a.content, faq_json: JSON.stringify(a.faqs), key_takeaways_json: JSON.stringify(a.key_takeaways) };
    assert.deepEqual(correctContentRow(row), [], a.slug);
  }
  for (const g of VERTICAL_GUIDES) {
    const row = { id: g.id, steps_json: JSON.stringify(g.steps), faq_json: JSON.stringify(g.faqs), intro_markdown: g.intro_markdown };
    assert.deepEqual(correctContentRow(row), [], g.slug);
  }
});
