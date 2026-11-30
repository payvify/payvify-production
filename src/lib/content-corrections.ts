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
 */

export const CONTENT_CORRECTIONS_MARKER_KEY = "content_corrections_v1";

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

// --- payvify.io has no testnet: merchants test with a small real payment ------
// Base Sepolia invoices are refused in production (NEXT_PUBLIC_ENABLE_TESTNET
// is off there, see lib/testnet.ts), and the payment simulator only exists for
// testnet invoices. Instructions to test on Base Sepolia, with the simulator or
// against a local copy of Payvify are replaced with a $1 payment on a mainnet.
// Accurate technical mentions (chain IDs, spoofing examples, RPC pool lists,
// database column names) are left alone. A literal dollar sign is written $
// in a replacement, so "$1" reads "$1" and not a capture group.
export const TESTNET_RULES: ReadonlyArray<CorrectionRule> = [
  { pattern: phrase("tested on Base Sepolia and live on"), replacement: "tested with a $1 payment and live on" },
  {
    pattern: phrase(
      "- **Keep Base Sepolia Enabled for Staging:** Test end-to-end checkout and webhook automation with zero mainnet cost using Payvify's built-in Base Sepolia simulator before going live."
    ),
    replacement:
      "- **Test With a Small Real Payment First:** Run one $1 invoice through checkout and webhook automation on Base or Solana, where the network fee is under a cent, before going live.",
  },
  {
    pattern: phrase(
      "Base Sepolia Testnet is enabled out of the box on every Payvify account, complete with a 1-click local payment simulator so engineering teams can verify HMAC-SHA256 webhook fulfillment in minutes before flipping store invoices to Base, Polygon, Arbitrum, or BNB Chain mainnet."
    ),
    replacement:
      "Create a $1 invoice and pay it yourself with USDC on Base or Solana, where the network fee is under a cent, so engineering teams can verify HMAC-SHA256 webhook fulfillment in minutes before sending invoices to customers.",
  },
  {
    pattern: phrase("Once staging tests pass on Base Sepolia and your first live mainnet order settles"),
    replacement: "Once a $1 test payment passes end to end and your first live order settles",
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
    replacement: "Place a $1 test WooCommerce order, pay it with USDC on Base from your own wallet on the hosted checkout page,",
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
    replacement: "HMAC webhook ingestion with a **$1 invoice paid in USDC on Base or Solana**, where the network fee is under a cent.",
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
  { pattern: phrase("Generate a Test Invoice Link on Base Sepolia First"), replacement: "Generate a $1 Test Invoice Link First" },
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
    replacement: "the $1.00 test payment appears in your Net Income Ledger",
  },
  { pattern: phrase("by switching the Network dropdown from `Base Sepolia` to "), replacement: "by choosing " },
  {
    pattern: phrase(
      "- **Mistake 2 — Sharing a Base Sepolia Test Link With a Real Client:** Testnet links display a prominent amber **TESTNET** badge on `/pay/[id]` and accept valueless sandbox tokens."
    ),
    replacement:
      "- **Mistake 2 — Reusing Your $1 Test Link for a Real Client:** Create a fresh invoice for every client so each payment matches its own order.",
  },
  {
    pattern: phrase(
      "You can verify the entire checkout, ledger, and CSV export workflow risk-free in 60 seconds using Base Sepolia Testnet before sending your first live mainnet link."
    ),
    replacement:
      "You can verify the entire checkout, ledger, and CSV export workflow in a few minutes with a $1 payment of your own before sending your first client link.",
  },
  {
    pattern: phrase("the lifecycle state machine behaves identically across mainnet and Base Sepolia Testnet."),
    replacement: "the lifecycle state machine behaves identically on every supported network.",
  },
  { pattern: phrase("Execute an End-to-End Smoke Test on Base Sepolia Testnet"), replacement: "Execute an End-to-End Smoke Test With a $1 Payment" },
  {
    pattern: phrase("Before switching default checkout defaults to Base Mainnet or Arbitrum One, run a full rehearsal on `base_sepolia`:"),
    replacement: "Before sending customers to checkout, run a full rehearsal with a real $1 payment on Base:",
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
      "Create a $1 invoice inside /dashboard, open its /pay/[invoice_id] checkout page and pay it with USDC on Base or Solana, where the network fee is under a cent—testing the entire state transition and HMAC webhook loop exactly as customers will use it.",
  },
  { pattern: phrase(" (or Payvify's zero-gas 1-Click Local Simulator!)"), replacement: "" },
  {
    pattern: phrase("Complete a Base Sepolia test purchase for a digital SKU"),
    replacement: "Complete a $1 test purchase for a digital SKU on Base",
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
    replacement: "testing live HMAC-SHA256 order transitions with a $1 order,",
  },
  {
    pattern: phrase("Base, Polygon, Arbitrum One, BNB Smart Chain, and Base Sepolia (protected by"),
    replacement: "Base, Polygon, Arbitrum One and BNB Smart Chain (protected by",
  },
  {
    pattern: phrase(
      "Start with `base_sepolia` + `USDC` for your initial end-to-end verification test before switching to `base` or `polygon` for production customers."
    ),
    replacement: "Start with `base` + `USDC` and a $1 test order for your initial end-to-end verification before opening checkout to customers.",
  },
  {
    pattern: phrase(
      "On the hosted checkout page, click **Simulate Testnet Payment** (available on Base Sepolia). Payvify marks the invoice `paid`,"
    ),
    replacement: "On the hosted checkout page, pay the $1 order from your own wallet with USDC on Base. Once it confirms, Payvify marks the invoice `paid`,",
  },
  { pattern: phrase("Once your sandbox order shows"), replacement: "Once your $1 test order shows" },
  {
    pattern: phrase("change Default Network from `base_sepolia` to `base` (Base Mainnet) or `polygon` (Polygon Mainnet), and save."),
    replacement: "confirm Default Network is `base` (Base Mainnet) or `polygon` (Polygon Mainnet), and save.",
  },
  {
    pattern: phrase("Testing end-to-end on Base Sepolia Testnet first lets you confirm"),
    replacement: "Testing end-to-end with a $1 order first lets you confirm",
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
  { pattern: phrase("initiate a Base Sepolia test checkout"), replacement: "initiate a $1 test checkout on Base" },
  { pattern: phrase("connected to Base Sepolia for testing"), replacement: "holding a little USDC on Base for a $1 test" },
  {
    pattern: phrase("ideal for testing [Base Sepolia](/docs) and collecting your first"),
    replacement: "ideal for a first $1 test payment and collecting your first",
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

  // --- Links to asset pages that no longer exist (EURC and ETH are not accepted)
  // The link text excludes "[" so a match can never start at an earlier bracket
  // (the opening bracket of a JSON array, for one).
  { pattern: /\[([^[\]\n]+)\]\(\/accept\/(?:eurc|eth)\)/g, replacement: "$1" },
  // The same pages named in running text and in a guide's related links.
  {
    pattern: phrase(
      "If you also accept ETH via /accept/eth, sweeping ETH into USDC on the same day locks your USD cost basis immediately."
    ),
    replacement:
      "If you also hold ETH, sweeping it into USDC on the same day locks your USD cost basis immediately.",
  },
  {
    pattern: /\{"label":"Accept (?:EURC|ETH) Payments","href":"\/accept\/(?:eurc|eth)"\},/g,
    replacement: "",
  },
  ...TESTNET_RULES,
];

/** Applies every correction rule to a piece of stored text. */
export function correctContentText(text: string): string {
  if (!text) return text;
  let result = text;
  for (const rule of RULES) {
    result = result.replace(rule.pattern, rule.replacement);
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
