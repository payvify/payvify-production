/**
 * Corrections to stored articles and guides.
 *
 * The articles were written with claims the product does not support: that the
 * router contract was audited, that sanctions screening takes under a
 * millisecond, that verification has 99.99% uptime. The pages built from code
 * were corrected by editing them; the articles live in the database, so the same
 * corrections are expressed here as text rules and applied once to stored rows
 * (see `applyStoredContentCorrections` in db.ts), keeping the original text in
 * a backup table.
 *
 * Rules are narrow on purpose. Each one targets a phrase that makes a claim about
 * Payvify itself and leaves alone the same word used accurately elsewhere
 * ("audited OpenZeppelin libraries", "security auditors", an audited wallet).
 * Applying the rules twice gives the same text as applying them once. No rule
 * introduces a quote, backslash or line break, so text inside JSON columns stays
 * valid JSON.
 *
 * Stored text and the seed modules may state admin settings as tokens
 * ({{fee_percent}}, {{min_invoice}}, see settings-text.ts). A rule matches text
 * as it reads at the WRITTEN settings, so a phrase written with "0.5%" also
 * matches the same phrase written with {{fee_percent}} (see correctContentText).
 */

import { WRITTEN_SETTINGS_TEXT_VALUES, renderSettingsToken } from "./settings-text";

/**
 * Recorded once the rules below have run. The rules run only during a full
 * bootstrap, which starts when a marker is missing, so a new version of the
 * key makes the next deploy apply the rules added since (v2: FEE_LIMIT_RULES).
 * Rules that already ran find nothing left to change. v3: after the rules, the
 * bootstrap writes settings tokens into the stored articles, guides and seeded
 * ad slots (content-settings-tokens.ts); the key is recorded once both are done.
 */
// Stays at v2 for one deploy: the code that renders every settings token goes
// live first, and the next deploy moves the key to v3, so the stored text is
// converted while that code is already serving it (no raw token in between).
export const CONTENT_CORRECTIONS_MARKER_KEY = "content_corrections_v2";

interface CorrectionRule {
  pattern: RegExp;
  replacement: string;
}

/** Builds a pattern from literal text, tolerating any whitespace where the text has a space. */
function phrase(text: string): RegExp {
  const escaped = text
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/ /g, "\\s+");
  return new RegExp(escaped, "g");
}

/**
 * phrase() for text in which "$5" is the fee balance limit: each "$5" of the
 * text matches only an amount of exactly five dollars, never the start of
 * "$50", "$5,000" or "$5.20".
 */
function limitPhrase(text: string): RegExp {
  const source = phrase(text).source.replace(/\\\$5(?![0-9])/g, () => "\\$5(?![0-9]|[.,][0-9])");
  return new RegExp(source, "g");
}

// --- payvify.io has no testnet: merchants test with a small real payment ------
// Base Sepolia invoices are refused in production (NEXT_PUBLIC_ENABLE_TESTNET
// is off there, see lib/testnet.ts), and the payment simulator only exists for
// testnet invoices. Instructions to test on Base Sepolia, with the simulator or
// against a local copy of Payvify are replaced with a $1 payment on a mainnet.
// Accurate technical mentions (chain IDs, spoofing examples, RPC pool lists,
// database column names) are left alone. A literal dollar sign is written $$
// in a replacement (String.replace turns $$ into $), so "$$1" reads "$1" and
// never a capture group or another $ sequence.
export const TESTNET_RULES: ReadonlyArray<CorrectionRule> = [
  { pattern: phrase("tested on Base Sepolia and live on"), replacement: "tested with a $$1 payment and live on" },
  {
    pattern: phrase(
      "- **Keep Base Sepolia Enabled for Staging:** Test end-to-end checkout and webhook automation with zero mainnet cost using Payvify's built-in Base Sepolia simulator before going live."
    ),
    replacement:
      "- **Test With a Small Real Payment First:** Run one $$1 invoice through checkout and webhook automation on Base or Solana, where the network fee is under a cent, before going live.",
  },
  {
    pattern: phrase(
      "Base Sepolia Testnet is enabled out of the box on every Payvify account, complete with a 1-click local payment simulator so engineering teams can verify HMAC-SHA256 webhook fulfillment in minutes before flipping store invoices to Base, Polygon, Arbitrum, or BNB Chain mainnet."
    ),
    replacement:
      "Create a $$1 invoice and pay it yourself with USDC on Base or Solana, where the network fee is under a cent, so engineering teams can verify HMAC-SHA256 webhook fulfillment in minutes before sending invoices to customers.",
  },
  {
    pattern: phrase("Once staging tests pass on Base Sepolia and your first live mainnet order settles"),
    replacement: "Once a $$1 test payment passes end to end and your first live order settles",
  },
  { pattern: phrase("## Local Development and Webhook Debugging"), replacement: "## Testing and Webhook Debugging" },
  {
    pattern: phrase("When testing WooCommerce + Payvify locally on `http://localhost:3000`:"),
    replacement: "When testing WooCommerce with Payvify before launch:",
  },
  {
    pattern: phrase("directly from `http://localhost:3000/docs/woocommerce`"),
    replacement: "directly from `https://payvify.io/docs/woocommerce`",
  },
  {
    pattern: phrase(
      "Point the plugin's **API Base URL** setting to `http://localhost:3000` and select `base_sepolia` as your test network."
    ),
    replacement: "Keep the plugin's **API Base URL** setting at `https://payvify.io` and select `base` with `USDC` for your test order.",
  },
  {
    pattern: phrase("Webhook Secret from `http://localhost:3000/dashboard`."),
    replacement: "Webhook Secret from `https://payvify.io/dashboard`.",
  },
  {
    pattern: phrase("Place a test WooCommerce order, simulate or submit a Base Sepolia payment on the hosted checkout page,"),
    replacement: "Place a $$1 test WooCommerce order, pay it with USDC on Base from your own wallet on the hosted checkout page,",
  },
  {
    pattern: phrase("(`http://localhost:3000/pay/inv_...` locally or `https://payvify.io/pay/inv_...` in production)"),
    replacement: "(`https://payvify.io/pay/inv_...`)",
  },
  {
    pattern: phrase(
      "run four boundary test cases against [Base Sepolia sandbox mode](/guides/receive-first-crypto-payment-no-code) and mainnet configuration tables:"
    ),
    replacement:
      "run four boundary test cases against your invoice and amount logic, paying the smallest one for real as in the [first-payment guide](/guides/receive-first-crypto-payment-no-code):",
  },
  { pattern: phrase("## Testing End-to-End Locally on Base Sepolia"), replacement: "## Testing End to End With a Small Real Payment" },
  {
    pattern: phrase("HMAC webhook ingestion on **Base Sepolia Testnet** (`NEXT_PUBLIC_ENABLE_TESTNET=true`)."),
    replacement: "HMAC webhook ingestion with a **$$1 invoice paid in USDC on Base or Solana**, where the network fee is under a cent.",
  },
  {
    pattern: phrase(
      "Payvify ships with Base Sepolia pre-configured out of the box on `http://localhost:3000`, allowing engineering teams to verify every state transition locally at zero cost before accepting live mainnet stablecoins."
    ),
    replacement:
      "Paying it from a wallet of your own lets engineering teams verify every state transition for a few cents before accepting customer payments.",
  },
  { pattern: phrase("**Arbitrum**, **BNB Chain**, and **Base Sepolia**:"), replacement: "**Arbitrum** and **BNB Chain**:" },
  {
    pattern: phrase("operational across Base, Polygon, Arbitrum One, BNB Smart Chain, and Base Sepolia Testnet."),
    replacement: "operational on every network you add a payout address for.",
  },
  { pattern: phrase("Generate a Test Invoice Link on Base Sepolia First"), replacement: "Generate a $$1 Test Invoice Link First" },
  {
    pattern: phrase("Enter `50.00`, choose `USDC`, and select **Base Sepolia (Testnet)** from the Network dropdown."),
    replacement: "Enter `1.00`, choose `USDC`, and select **Base** from the Network dropdown.",
  },
  {
    pattern: phrase(
      "Because this first test uses **Base Sepolia**, scroll to the amber **Base Sepolia Local Sandbox Active** bar and click **Simulate Testnet Payment**."
    ),
    replacement: "Pay it from a wallet of your own with USDC on Base; the network fee is under a cent.",
  },
  {
    pattern: phrase("Watch the progress bar transition to `Confirmed & Settled` immediately!"),
    replacement: "Watch the progress bar move to `Confirmed & Settled` within seconds.",
  },
  {
    pattern: phrase("the $50.00 test payment appears in your Net Income Ledger"),
    replacement: "the $$1.00 test payment appears in your Net Income Ledger",
  },
  { pattern: phrase("by switching the Network dropdown from `Base Sepolia` to "), replacement: "by choosing " },
  {
    pattern: phrase(
      "- **Mistake 2 — Sharing a Base Sepolia Test Link With a Real Client:** Testnet links display a prominent amber **TESTNET** badge on `/pay/[id]` and accept valueless sandbox tokens."
    ),
    replacement:
      "- **Mistake 2 — Reusing Your $$1 Test Link for a Real Client:** Create a fresh invoice for every client so each payment matches its own order.",
  },
  {
    pattern: phrase(
      "You can verify the entire checkout, ledger, and CSV export workflow risk-free in 60 seconds using Base Sepolia Testnet before sending your first live mainnet link."
    ),
    replacement:
      "You can verify the entire checkout, ledger, and CSV export workflow in a few minutes with a $$1 payment of your own before sending your first client link.",
  },
  {
    pattern: phrase("the lifecycle state machine behaves identically across mainnet and Base Sepolia Testnet."),
    replacement: "the lifecycle state machine behaves identically on every supported network.",
  },
  { pattern: phrase("Execute an End-to-End Smoke Test on Base Sepolia Testnet"), replacement: "Execute an End-to-End Smoke Test With a $$1 Payment" },
  {
    pattern: phrase("Before switching default checkout defaults to Base Mainnet or Arbitrum One, run a full rehearsal on `base_sepolia`:"),
    replacement: "Before sending customers to checkout, run a full rehearsal with a real $$1 payment on Base:",
  },
  {
    // Inside steps_json the quotes are escaped: the pattern matches \" and the
    // replacement adds no quote.
    pattern: /Trigger `POST \/api\/checkout\/crypto` with `network: \\"base_sepolia\\"` and `amount: 12\.50`\./g,
    replacement: "Trigger `POST /api/checkout/crypto` with network base and an amount of 1.00.",
  },
  {
    pattern: phrase("connect a testnet wallet funded with Base Sepolia ETH and test USDC, and complete settlement."),
    replacement: "connect your own wallet holding a little USDC on Base, and complete settlement.",
  },
  {
    pattern: phrase("Confirm your application database stores the exact Base Sepolia tx_hash,"),
    replacement: "Confirm your application database stores the exact tx_hash,",
  },
  {
    pattern: phrase("for example, 'SaaS Staging (Base Sepolia)' and 'SaaS Production (Mainnet)'—each"),
    replacement: "for example, a staging store and a production store—each",
  },
  {
    pattern: phrase("Configured 0x payout wallets on Base, Polygon, Arbitrum, BNB Smart Chain, or Base Sepolia Testnet"),
    replacement: "Configured 0x payout wallets on Base, Polygon, Arbitrum or BNB Smart Chain",
  },
  { pattern: /(?<=PAYVIFY_API_BASE_URL=\\")http:\/\/localhost:3000/g, replacement: "https://payvify.io" },
  {
    pattern: phrase("How can I test Payvify without acquiring any testnet gas tokens?"),
    replacement: "How can I test Payvify cheaply before taking customer payments?",
  },
  {
    pattern: phrase(
      "Create an invoice on Base Sepolia Testnet inside /dashboard, open its /pay/[invoice_id] checkout page, and click the 'Simulate Testnet Payment' button—testing the entire state transition and HMAC webhook loop locally with zero faucet tokens."
    ),
    replacement:
      "Create a $$1 invoice inside /dashboard, open its /pay/[invoice_id] checkout page and pay it with USDC on Base or Solana, where the network fee is under a cent—testing the entire state transition and HMAC webhook loop exactly as customers will use it.",
  },
  { pattern: phrase(" (or Payvify's zero-gas 1-Click Local Simulator!)"), replacement: "" },
  {
    pattern: phrase("Complete a Base Sepolia test purchase for a digital SKU"),
    replacement: "Complete a $$1 test purchase for a digital SKU on Base",
  },
  { pattern: /(?<=curl -X POST \\")http:\/\/localhost:3000(?=\/api\/v1\/invoices)/g, replacement: "https://payvify.io" },
  { pattern: phrase("(or local tunnel during Base Sepolia testing)"), replacement: "(or a local tunnel during development)" },
  {
    pattern: phrase("How can I test Payvify webhooks locally on localhost before deploying to production?"),
    replacement: "How can I test Payvify webhooks against my local machine before deploying?",
  },
  {
    pattern: phrase(
      "When both Payvify and your test storefront run locally on your machine, you can pass an explicit http://localhost:4000/api/webhooks/payvify URL in callback_url! If testing against a remote staging app, use Cloudflare Tunnel"
    ),
    replacement: "Payvify delivers webhooks only to public addresses, so expose your local storefront through a tunnel: use Cloudflare Tunnel",
  },
  {
    pattern: phrase("testing live HMAC-SHA256 order transitions on Base Sepolia,"),
    replacement: "testing live HMAC-SHA256 order transitions with a $$1 order,",
  },
  {
    pattern: phrase("Base, Polygon, Arbitrum One, BNB Smart Chain, and Base Sepolia (protected by"),
    replacement: "Base, Polygon, Arbitrum One and BNB Smart Chain (protected by",
  },
  {
    pattern: phrase(
      "Start with `base_sepolia` + `USDC` for your initial end-to-end verification test before switching to `base` or `polygon` for production customers."
    ),
    replacement: "Start with `base` + `USDC` and a $$1 test order for your initial end-to-end verification before opening checkout to customers.",
  },
  {
    pattern: phrase(
      "On the hosted checkout page, click **Simulate Testnet Payment** (available on Base Sepolia). Payvify marks the invoice `paid`,"
    ),
    replacement: "On the hosted checkout page, pay the $$1 order from your own wallet with USDC on Base. Once it confirms, Payvify marks the invoice `paid`,",
  },
  { pattern: phrase("Once your sandbox order shows"), replacement: "Once your $$1 test order shows" },
  {
    pattern: phrase("change Default Network from `base_sepolia` to `base` (Base Mainnet) or `polygon` (Polygon Mainnet), and save."),
    replacement: "confirm Default Network is `base` (Base Mainnet) or `polygon` (Polygon Mainnet), and save.",
  },
  {
    pattern: phrase("Testing end-to-end on Base Sepolia Testnet first lets you confirm"),
    replacement: "Testing end-to-end with a $$1 order first lets you confirm",
  },
  {
    pattern: phrase(" in production (or `http://localhost:3000` when running WordPress + Payvify locally on the same machine)"),
    replacement: "",
  },
  {
    pattern: phrase(
      ", or keep a dedicated sandbox subdomain (sandbox.payvify.io) with Base Sepolia enabled for developer integration testing."
    ),
    replacement: ", and test integrations with a small real payment.",
  },
  {
    pattern: phrase("[BNB Smart Chain](/networks/bnb-chain), and Base Sepolia."),
    replacement: "and [BNB Smart Chain](/networks/bnb-chain).",
  },
  { pattern: phrase("initiate a Base Sepolia test checkout"), replacement: "initiate a $$1 test checkout on Base" },
  { pattern: phrase("connected to Base Sepolia for testing"), replacement: "holding a little USDC on Base for a $$1 test" },
  {
    pattern: phrase("ideal for testing [Base Sepolia](/docs) and collecting your first"),
    replacement: "ideal for a first $$1 test payment and collecting your first",
  },
  {
    pattern: phrase("(`Base`, `Polygon`, `Arbitrum`, `BNB Smart Chain`, or `Base Sepolia`)"),
    replacement: "(`Base`, `Polygon`, `Arbitrum` or `BNB Smart Chain`)",
  },  {
    pattern: phrase("with network='base_sepolia' and confirm HTTP 200"),
    replacement: "with network='base' and confirm HTTP 200",
  },
  // The custom checkout example pays on the network of the invoice, a mainnet.
  { pattern: phrase("import { baseSepolia } from"), replacement: "import { base } from" },
  { pattern: phrase("chain: baseSepolia,"), replacement: "chain: base," },
  {
    pattern: phrase("Free sandbox testing for `router_split` & `direct_p2p`"),
    replacement: "Testnet only, not accepted on payvify.io",
  },
  {
    pattern: phrase("Base Sepolia faucet & staging webhook integration tests"),
    replacement: "Testnet experiments only, never connected to live checkout",
  },
];

// --- WooCommerce plugin 2.0, webhook field names, network counts (2026-11-30) -
// The WooCommerce setup guide still described the single-file 1.x plugin: a
// download button for the PHP file, a zip to make by hand, settings that no
// longer exist (Default Network, a callback URL to paste into the dashboard)
// and the webhook address with its words swapped. The plugin is a zip now,
// works for USD and EUR stores, offers every coin (the customer chooses by
// default) and sends its webhook URL with each invoice. These rules run after
// TESTNET_RULES, whose output some of them match. Literal dollar signs are
// written $$ in replacements. The endpoint rule is last: earlier rules match
// sentences that still contain the old name.
export const PLUGIN_AND_API_RULES: ReadonlyArray<CorrectionRule> = [
  // Key takeaway: version 2 checks the stored invoice id, the timestamp and the amount.
  {
    pattern: phrase(
      "Binding both the Payvify invoice_id and WooCommerce wc_order_key inside signed JSON metadata prevents cross-site or replay spoofing of order completions."
    ),
    replacement:
      "Each order stores its Payvify invoice_id, and a webhook is accepted only when its signed invoice_id, timestamp and amount match that order, which stops spoofed or replayed order completions.",
  },
  // Step 2: the download is a zip that WordPress installs as it is.
  {
    pattern: phrase("Download and Install the Single-File payvify-woocommerce.php Plugin"),
    replacement: "Download and Install the Payvify for WooCommerce Plugin",
  },
  {
    pattern: phrase("click **Download payvify-woocommerce.php** (served directly from `/api/docs/woocommerce-plugin`)."),
    replacement: "click **Download the plugin (.zip)**.",
  },
  {
    pattern: phrase(
      "**ZIP Upload via WP-Admin:** Compress `payvify-woocommerce.php` into `payvify-woocommerce.zip`, open"
    ),
    replacement: "**ZIP Upload via WP-Admin:** Open",
  },
  {
    pattern: phrase(
      "Create folder `wp-content/plugins/payvify-woocommerce/`, place `payvify-woocommerce.php` inside it with"
    ),
    replacement:
      "Download the single file `payvify-woocommerce.php` from the same page, create folder `wp-content/plugins/payvify-woocommerce/` and place the file there with",
  },
  {
    pattern: phrase("activate **Payvify Non-Custodial Crypto Gateway** in your Plugins list"),
    replacement: "activate **Payvify for WooCommerce** in your Plugins list",
  },
  {
    pattern: phrase("verify 'Payvify USDC / USDT (Non-Custodial)' appears as an available payment method."),
    replacement: "verify that Payvify appears as an available payment method.",
  },
  // Step 3: the settings of version 2.
  {
    pattern: phrase("Configure Gateway Endpoint, API Key, HMAC Secret, and Default Network"),
    replacement: "Configure the API Key, Webhook Secret, and Coins Offered",
  },
  {
    pattern: phrase("- **Enable/Disable:** Check **Enable Payvify Stablecoin Checkout**."),
    replacement: "- **Enabled:** Tick the box to offer Payvify at checkout.",
  },
  {
    pattern: phrase("- **Checkout Title:** `Pay with USDC or USDT (Instant, Zero FX Fee)`."),
    replacement: "- **Title shown at checkout:** Keep `Pay with crypto` or write your own.",
  },
  {
    pattern: phrase("- **Payvify Gateway Base URL:** `https://payvify.io`."),
    replacement: "- **Payvify URL:** Keep `https://payvify.io`.",
  },
  {
    pattern: phrase("- **Merchant Store API Key:** Paste your `pvf_live_...` key."),
    replacement: "- **API key:** Paste your `pvf_live_...` key.",
  },
  {
    pattern: phrase("- **Webhook HMAC Secret:** Paste your `whsec_...` secret."),
    replacement: "- **Webhook secret:** Paste your `whsec_...` secret.",
  },
  {
    pattern: phrase(
      "- **Default Network & Currency:** Start with `base` + `USDC` and a $1 test order for your initial end-to-end verification before opening checkout to customers."
    ),
    replacement:
      "- **Coins offered:** Keep **Customer chooses on the Payvify payment page** to offer every coin your store has a payout address for, or choose a single network and coin such as USDC on Base.",
  },
  {
    pattern: phrase(
      "Also copy the auto-generated **WooCommerce Callback URL** displayed on that settings screen (formatted as `https://yourstore.com/?wc-api=wc_gateway_payvify`) and paste it into your store's **Callback URL** field inside Payvify `/dashboard`."
    ),
    replacement:
      "The read-only **Webhook URL** on that screen (`https://yourstore.com/?wc-api=wc_payvify_gateway`) is sent with every invoice, so there is nothing to paste into Payvify; allow it in your firewall. Then click **Test connection**: it should report that the API key is valid.",
  },
  {
    pattern: phrase("Save settings in both WooCommerce and Payvify /dashboard, then"),
    replacement: "Save the settings, then",
  },
  // Step 4: a real $1 order, paid with the coin the customer chooses.
  {
    pattern: phrase("Place a Sandbox Test Order and Trigger Simulated HMAC Fulfillment"),
    replacement: "Place a $$1 Test Order and Pay It From Your Wallet",
  },
  {
    pattern: phrase("choose **Pay with USDC or USDT**, and click **Place Order**."),
    replacement: "choose **Pay with crypto**, and click **Place Order**.",
  },
  {
    pattern: phrase(
      "containing the order total, `order_id`, `wc_order_key`, `callback_url`, and `success_url` (your WooCommerce order-received page)"
    ),
    replacement:
      "containing the order total and its currency (USD or EUR), `order_id`, `callback_url`, and `success_url` (your WooCommerce order-received page)",
  },
  // Step 6: there is no default network any more.
  {
    pattern: phrase("Switch Default Network to Base or Polygon Mainnet for Live Revenue"),
    replacement: "Check the Coins You Offer and Go Live",
  },
  {
    pattern: phrase("confirm Default Network is `base` (Base Mainnet) or `polygon` (Polygon Mainnet), and save."),
    replacement: "check that **Coins offered** is set the way you want (the customer chooses by default), and save.",
  },
  {
    pattern: phrase("`hash_equals()` HMAC + `wc_order_key` match"),
    replacement: "`hash_equals()` HMAC + invoice id, timestamp and amount match",
  },

  // The WooCommerce webhooks article shows code of its own, not the plugin's.
  {
    pattern: phrase("we examine the complete end-to-end architecture of the official"),
    replacement: "we walk through an end-to-end architecture modelled on the official",
  },
  // Euro stores are supported: only other store currencies need converting.
  {
    pattern: phrase(
      "If your store prices products in EUR, GBP, or CAD, ensure your pricing layer converts the order total to USD equivalent prior to calling"
    ),
    replacement:
      "A store priced in EUR can send its euro totals as they are (`amount_currency` EUR), and a customer paying in EURC then sends exactly that many EURC. If your store prices products in GBP, CAD or another currency, convert the order total to USD or EUR before calling",
  },

  // Webhook fields that do not exist: the body has base_amount (USD, a
  // number) and pay_amount (coin units, a string), not amount_usd or
  // pay_amount_units.
  {
    pattern: phrase("`parseUnits(payload.amount_usd, 2)`"),
    replacement: "`parseUnits(String(payload.base_amount), 2)`",
  },
  {
    pattern: phrase(
      "If inspecting `pay_amount_units` in custom analytics scripts, pass the string directly into `BigInt(payload.pay_amount_units)`."
    ),
    replacement:
      "To work in base units in custom analytics scripts, pass the `pay_amount` string to `parseUnits(payload.pay_amount, decimals)` with the token's decimals.",
  },
  {
    // Plain text column: the quotes in the pattern are the article's own.
    pattern: phrase(
      'Python\'s native arbitrary-precision `int` handles 256-bit `uint256` integers (`int(payload["pay_amount_units"])`) without overflow.'
    ),
    replacement:
      "Python's native arbitrary-precision `int` handles 256-bit `uint256` integers without overflow, so scaling the `Decimal` of `pay_amount` by the token's decimals gives exact base units.",
  },

  // Payvify has nine networks; four of them are EVM networks.
  {
    pattern: phrase("While Payvify supports all four production mainnets simultaneously,"),
    replacement: "While Payvify accepts payments on all {{network_count,word}} of its networks at the same time,",
  },
  {
    pattern: phrase("across all four production mainnets supported natively in Payvify's"),
    replacement: "across the four EVM mainnets in Payvify's",
  },

  // What was left of the testnet flow in the first-payment guide.
  {
    pattern: phrase("Simulate On-Chain Finality and Inspect the 3-Stage Verification Bar"),
    replacement: "Pay the $$1 Invoice and Watch the 3-Stage Verification Bar",
  },
  {
    pattern: phrase("`UI Design Milestone #1 (Sandbox Test)`"),
    replacement: "`UI Design Milestone #1 (Test Payment)`",
  },

  // EURC on Base goes through the router only once the router lists it; until
  // then the merchant receives the full amount and the fee goes on the fee balance.
  {
    pattern: phrase(
      "of every settled [USDC](/accept/usdc), [USDT](/accept/usdt), or [EURC](/accept/eurc) invoice directly into"
    ),
    replacement:
      "of every settled [USDC](/accept/usdc) or [USDT](/accept/usdt) invoice, and of [EURC](/accept/eurc) once the router lists it, directly into",
  },
  {
    pattern: phrase("on Base Mainnet via `PayvifyRouter`, preserving exact 1:1 Euro parity"),
    replacement:
      "on Base Mainnet, through `PayvifyRouter` once it lists EURC (until then the full amount reaches you and the fee goes on your fee balance), preserving exact 1:1 Euro parity",
  },

  // The WooCommerce webhook address is ?wc-api=wc_payvify_gateway. Case
  // sensitive: the PHP class WC_Gateway_Payvify keeps its name.
  { pattern: /wc_gateway_payvify/g, replacement: "wc_payvify_gateway" },
];

// --- Public payment page, invoice link labels, content counts (2026-11-30) ---
// The /@username page now asks for Amount, Currency (USD or EUR) and Coin,
// where "Any coin (choose on the next page)" lets the payer choose on the
// payment page; its badge reads "Paid straight to their own wallet". The guide
// that walked through token and chain menus (Base Sepolia among them) follows
// the page; one rule matches the sentence as TESTNET_RULES left it, so these
// rules run after that group. The dashboard card and button for one-off
// invoices are now "Invoice link and QR code" and "Create invoice link", so
// they are not confused with the new payment links. Stored text no longer
// says how many guides or articles exist: a 21st guide goes live on
// 2026-12-02. No replacement holds a quote, backslash, line break or $.
export const PROFILE_AND_COUNT_RULES: ReadonlyArray<CorrectionRule> = [
  // The public payment profile guide: introduction and its step 2.
  {
    pattern: phrase(
      "**Direct Non-Custodial Settlement (0.5% Fee)** badge, network selector, and optional client reference note."
    ),
    replacement:
      "a **Paid straight to their own wallet** badge, amount and currency fields, a coin selector, and an optional client reference note.",
  },
  {
    pattern: phrase("Choose a preset quick-amount pill or type a custom USD value (minimum $0.50)."),
    replacement: "Pick a suggested amount or type your own under **Amount**, and choose USD or EUR under **Currency**.",
  },
  {
    pattern: phrase(
      "Select preferred token (`USDC` or `USDT`) and settlement chain (`Base`, `Polygon`, `Arbitrum` or `BNB Smart Chain`)."
    ),
    replacement:
      "Under **Coin**, keep **Any coin (choose on the next page)** or pick one of the coins your store accepts, such as USDC on Base.",
  },
  {
    pattern: phrase("Fill in the **Invoice Reference or Client Note** field"),
    replacement: "Fill in the **Invoice Reference or Client Note (Optional)** field",
  },
  {
    pattern: phrase(
      ", which provisions a dedicated invoice via `POST /api/public/pay/[username]` (protected by IP rate limiting) and launches `/pay/[invoice_id]`."
    ),
    replacement:
      ". Payvify creates the invoice through `POST /api/public/pay/[username]` (rate limited per IP address). With **Any coin** the visitor goes on to `/pay/[invoice_id]` to choose the coin; with a coin picked, the payment details open on the same page.",
  },

  // The one-off invoice card and its button on the dashboard.
  {
    pattern: phrase("**10-Second Payment Link & PDF QR Generator**"),
    replacement: "**Invoice link and QR code** card",
  },
  {
    pattern: phrase("**10-Second Payment Link Generator** card"),
    replacement: "**Invoice link and QR code** card",
  },
  {
    pattern: phrase("the 10-Second Payment Link & PDF QR Generator creates"),
    replacement: "the Invoice link and QR code card creates",
  },
  { pattern: phrase("**Create Payment Link & QR**"), replacement: "**Create invoice link**" },

  // Counts of guides and articles go stale as content is published.
  {
    pattern: phrase("Payvify's complete **20-Guide Operational Academy**"),
    replacement: "Payvify's **Operational Guide Academy**",
  },
  {
    pattern: phrase("## Your Complete 60-Piece Implementation Roadmap on Payvify"),
    replacement: "## Your Implementation Roadmap on Payvify",
  },
];

// --- The fee balance limit follows the super admin setting (2026-11-30) ------
// The platform fee balance limit (the amount owed at which Bitcoin, Litecoin,
// Dogecoin, TRON, the native coins and direct transfers pause) is set in the
// super admin, so stored text no longer states it as "$5". It says
// {{fee_limit}}, and the sales whose fee reaches the limit {{fee_limit_sales}};
// every page replaces both with the current values when it renders
// (settings-text.ts), so a change in the admin shows everywhere at once. Only
// the limit and the sales derived from it become tokens: a $5 example order, a
// $5,000 invoice or the fee one sale adds ("every $1,000 adds $5") are true at
// any limit and stay. The rules match the calendar articles and guide as they
// were stored (content-verticals, now written with the tokens); the seeded
// articles and guides never state the limit. No replacement holds a quote,
// backslash, line break or $.
export const FEE_LIMIT_RULES: ReadonlyArray<CorrectionRule> = [
  // Before the shorter rule below, which would leave "$1,000" behind a token.
  {
    pattern: limitPhrase("When the balance reaches $5, which takes $1,000 of such payments,"),
    replacement: "When the balance reaches {{fee_limit}}, which takes {{fee_limit_sales}} of such payments,",
  },
  { pattern: limitPhrase("When the balance reaches $5,"), replacement: "When the balance reaches {{fee_limit}}," },
  { pattern: limitPhrase("When that balance reaches $5,"), replacement: "When that balance reaches {{fee_limit}}," },
  {
    pattern: limitPhrase("$5 is the fee on $1,000 of such payments"),
    replacement: "{{fee_limit}} is the fee on {{fee_limit_sales}} of such payments",
  },
  {
    pattern: limitPhrase("When it reaches $5, those methods pause"),
    replacement: "When it reaches {{fee_limit}}, those methods pause",
  },
  {
    // Four $250 tickets add $5 at 0.5%: at another limit it takes other sales.
    pattern: limitPhrase("Four $250 tickets paid in Bitcoin are enough to reach $5."),
    replacement: "Selling {{fee_limit_sales}} of tickets for Bitcoin is enough to reach {{fee_limit}}.",
  },
  { pattern: limitPhrase("Once it reaches $5, TRON,"), replacement: "Once it reaches {{fee_limit}}, TRON," },
  { pattern: limitPhrase("At $5, these methods pause"), replacement: "At {{fee_limit}}, these methods pause" },
  {
    pattern: limitPhrase("fee balance; at $5, TRON payments pause"),
    replacement: "fee balance; at {{fee_limit}}, TRON payments pause",
  },
  {
    pattern: limitPhrase("pauses these methods at $5 until"),
    replacement: "pauses these methods at {{fee_limit}} until",
  },
  { pattern: limitPhrase("sits at its $5 limit"), replacement: "sits at its {{fee_limit}} limit" },
  {
    pattern: limitPhrase("**The fee balance has a $5 limit.**"),
    // "an $8 limit" at a limit of $8: the article comes with the value.
    replacement: "**The fee balance has {{fee_limit,a}} limit.**",
  },
  { pattern: limitPhrase("pause when it reaches $5 until"), replacement: "pause when it reaches {{fee_limit}} until" },
  {
    // "One $2,000 sale adds $10, so settle after each large payment": the advice
    // followed only while one large sale passed a $5 limit. The fee a sale adds
    // stays; the advice now says what reaches the limit in force.
    pattern: phrase(", so settle after each large payment;"),
    replacement:
      ", and {{fee_limit_sales}} of such payments is enough to reach {{fee_limit}}, so pay the fee balance as it builds up;",
  },
];

const RULES: ReadonlyArray<CorrectionRule> = [
  // --- The router contract has not been audited -------------------------------
  { pattern: phrase("inside an audited Solidity router"), replacement: "inside a Solidity router" },
  { pattern: phrase("an unstoppable, audited Solidity router"), replacement: "a non-upgradeable Solidity router" },
  { pattern: phrase("to Audited Router Infrastructure"), replacement: "to Maintained Router Infrastructure" },
  { pattern: phrase("Audited pass-through smart contracts ("), replacement: "Pass-through smart contracts (" },
  { pattern: phrase("it is live, audited production software"), replacement: "it is live production software" },
  { pattern: phrase("whenever an audited PayvifyRouter smart contract"), replacement: "whenever a PayvifyRouter smart contract" },
  { pattern: phrase(", an audited pass-through atomic splitter"), replacement: ", a pass-through atomic splitter" },
  { pattern: phrase("Writing audited smart contracts and"), replacement: "Writing careful smart contracts and" },

  // --- Screening latency was never measured -----------------------------------
  { pattern: phrase("Sub-millisecond (`<1ms`) automated screening"), replacement: "Automated screening" },
  {
    pattern: phrase("in under 1 millisecond (<1ms)—adding zero external API latency"),
    replacement: "with one indexed lookup—adding no third-party API call",
  },
  { pattern: phrase("passes through sub-millisecond OFAC"), replacement: "passes through automated OFAC" },
  {
    pattern: phrase("with sub-millisecond latency and zero external API dependency"),
    replacement: "with zero external API dependency",
  },
  { pattern: phrase("in local SQLite in <1ms BEFORE"), replacement: "in the database BEFORE" },
  { pattern: phrase("Registration proceeds in `<1ms`."), replacement: "Registration proceeds." },
  { pattern: phrase("replays in `<1ms` before"), replacement: "replays before" },
  { pattern: phrase("addresses in `<1ms` against"), replacement: "addresses against" },
  { pattern: phrase("**Real-time `<1ms`** `strict`"), replacement: "**Real-time** `strict`" },
  // Every remaining use is an adjective in front of what it describes.
  { pattern: /`<1ms`\s+/g, replacement: "" },
  { pattern: /<1ms\s+/g, replacement: "" },

  // --- Uptime was never measured ---------------------------------------------
  {
    pattern: phrase("delivers 99.99% verification uptime without leaking infrastructure secrets"),
    replacement: "keeps verification available through a provider outage without leaking infrastructure secrets",
  },
  {
    pattern: phrase("enough for 99.99% payment uptime?"),
    replacement: "enough to keep payment verification available?",
  },
  {
    pattern: phrase("**`99.99%` composite multi-provider availability**"),
    replacement: "**Higher composite availability across independent providers**",
  },
  {
    pattern: phrase("Achieving 99.99% Verification Uptime Across EVM Chains"),
    replacement: "Keeping Verification Available Across EVM Chains",
  },
  {
    pattern: phrase("payment verification achieves **99.99% composite availability** even if"),
    replacement: "payment verification stays available even if",
  },

  // --- Absolutes about custody ------------------------------------------------
  {
    pattern: phrase("is non-upgradeable and holds zero token balances between blocks, removing"),
    replacement: "is non-upgradeable and never takes custody of a payment, removing",
  },
  {
    pattern: phrase("**Technically impossible** — tokens sit in merchant's own wallet"),
    replacement: "**Not possible for settled funds** — tokens sit in merchant's own wallet",
  },

  // Links to /accept/eurc and /accept/eth are kept: both pages exist (EURC on
  // Base and Solana, ETH on Base and Arbitrum One). Earlier versions of these
  // rules removed such links while the pages were missing; text corrected then
  // stays as it is, and new or reseeded text keeps its links.
  ...TESTNET_RULES,
  ...PLUGIN_AND_API_RULES,
  ...PROFILE_AND_COUNT_RULES,
  ...FEE_LIMIT_RULES,
];

/** A settings token as stored text writes it (settings-text.ts). */
// The token shape of settings-text.ts (an argument may carry a sign: {{invoice_expiry:+2}}).
const STORED_TOKEN = /\{\{[a-z][a-z0-9_]*(?::[+-]?[a-z0-9_.]+)?(?:,[a-z0-9]+)*\}\}/g;

/** Where one token sits in the text and where its figure sits in the reading. */
interface TokenSpan {
  start: number;
  end: number;
  viewStart: number;
  viewEnd: number;
}

/**
 * The text as it reads at the WRITTEN settings, with the place of every valid
 * token in both; null when the text holds no valid token.
 */
function writtenReading(text: string): { view: string; tokens: TokenSpan[] } | null {
  if (!text.includes("{{")) return null;
  const tokens: TokenSpan[] = [];
  let view = "";
  let at = 0;
  for (const m of text.matchAll(STORED_TOKEN)) {
    const figure = renderSettingsToken(m[0], WRITTEN_SETTINGS_TEXT_VALUES);
    if (figure === null) continue;
    view += text.slice(at, m.index);
    tokens.push({ start: m.index, end: m.index + m[0].length, viewStart: view.length, viewEnd: view.length + figure.length });
    view += figure;
    at = m.index + m[0].length;
  }
  if (tokens.length === 0) return null;
  return { view: view + text.slice(at), tokens };
}

/** The text index of a reading index; -1 inside a token's figure. */
function textIndexOf(tokens: TokenSpan[], viewIndex: number): number {
  let shift = 0;
  for (const t of tokens) {
    if (viewIndex <= t.viewStart) return viewIndex + shift;
    if (viewIndex < t.viewEnd) return -1;
    shift = t.end - t.viewEnd;
  }
  return viewIndex + shift;
}

/**
 * A replacement string with its $ sequences expanded the way
 * String.prototype.replace expands them ("$$" is a dollar sign, "$&" the
 * matched text). Capture groups hold the text as it reads at the WRITTEN
 * settings; no rule uses one.
 */
function expandReplacement(replacement: string, m: RegExpMatchArray, matched: string, before: string, after: string): string {
  if (!replacement.includes("$")) return replacement;
  const groupCount = m.length - 1;
  return replacement.replace(
    /\$(\$|&|`|'|<([^>]*)>|(\d)(\d)?)/g,
    (whole: string, sym: string, name: string | undefined, d1: string | undefined, d2: string | undefined) => {
      if (sym === "$") return "$";
      if (sym === "&") return matched;
      if (sym === "`") return before;
      if (sym === "'") return after;
      if (name !== undefined) return m.groups ? String(m.groups[name] ?? "") : whole;
      if (d1 !== undefined) {
        if (d2 !== undefined) {
          const two = Number(d1 + d2);
          if (two >= 1 && two <= groupCount) return m[two] ?? "";
        }
        const one = Number(d1);
        if (one >= 1 && one <= groupCount) return (m[one] ?? "") + (d2 ?? "");
      }
      return whole;
    }
  );
}

/**
 * One rule over text that holds settings tokens: the rule matches the text as
 * it reads at the WRITTEN settings, and a match replaces the tokens inside it
 * with the rest of the phrase. A match that starts or ends inside a token's
 * figure is left alone.
 */
function applyRuleToTokenizedText(text: string, reading: { view: string; tokens: TokenSpan[] }, rule: CorrectionRule): string {
  const pattern = rule.pattern.global ? rule.pattern : new RegExp(rule.pattern.source, `${rule.pattern.flags}g`);
  let out = "";
  let at = 0;
  for (const m of reading.view.matchAll(pattern)) {
    const start = textIndexOf(reading.tokens, m.index);
    const end = textIndexOf(reading.tokens, m.index + m[0].length);
    if (start < 0 || end < 0 || start < at) continue;
    out += text.slice(at, start) + expandReplacement(rule.replacement, m, text.slice(start, end), text.slice(0, start), text.slice(end));
    at = end;
  }
  return out + text.slice(at);
}

/**
 * Applies every correction rule to a piece of stored text. Text without
 * settings tokens is matched as it is. Text with tokens is matched as it reads
 * at the WRITTEN settings (settings-text.ts): a phrase written with "0.5%"
 * also corrects the same phrase written with {{fee_percent}}, and the tokens
 * outside a match stay as they are.
 */
export function correctContentText(text: string): string {
  if (!text) return text;
  let result = text;
  // The reading is worked out again only after a rule changed the text.
  let reading = writtenReading(result);
  for (const rule of RULES) {
    let next: string;
    if (!reading) {
      next = result.replace(rule.pattern, rule.replacement);
    } else {
      rule.pattern.lastIndex = 0;
      const matches = rule.pattern.test(reading.view);
      rule.pattern.lastIndex = 0;
      if (!matches) continue;
      next = applyRuleToTokenizedText(result, reading, rule);
    }
    if (next !== result) {
      result = next;
      reading = writtenReading(result);
    }
  }
  return result;
}

/** Columns that identify or locate a row, or hold citations; never rewritten. */
const PROTECTED_COLUMNS = new Set([
  "id",
  "slug",
  "canonical_url",
  "sources_json",
]);

export interface ColumnCorrection {
  column: string;
  original: string;
  corrected: string;
}

/**
 * Returns the columns of a row whose text changes under the rules. A `_json`
 * column is skipped when the corrected text would no longer parse.
 */
export function correctContentRow(
  row: Record<string, unknown>
): ColumnCorrection[] {
  const changes: ColumnCorrection[] = [];
  for (const [column, value] of Object.entries(row)) {
    if (typeof value !== "string" || !value) continue;
    if (PROTECTED_COLUMNS.has(column) || column.endsWith("_url") || column.endsWith("_at")) {
      continue;
    }
    const corrected = correctContentText(value);
    if (corrected === value) continue;
    if (column.endsWith("_json")) {
      try {
        JSON.parse(corrected);
      } catch {
        continue;
      }
    }
    changes.push({ column, original: value, corrected });
  }
  return changes;
}
