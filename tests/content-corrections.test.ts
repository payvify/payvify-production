import { test } from "node:test";
import assert from "node:assert/strict";
import {
  correctContentRow,
  correctContentText,
} from "../src/lib/content-corrections";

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

test("unlinks the asset pages that were removed and keeps the others", () => {
  assert.equal(
    correctContentText("onto Layer-2 [USDC](/accept/usdc) and [EURC](/accept/eurc). Contrary"),
    "onto Layer-2 [USDC](/accept/usdc) and EURC. Contrary"
  );
  assert.equal(
    correctContentText("how **[EURC](/accept/eurc) (Euro Coin)** and [ETH](/accept/eth) work"),
    "how **EURC (Euro Coin)** and ETH work"
  );
});

test("drops the removed pages from running text and from related links", () => {
  assert.equal(
    correctContentText("If you also accept ETH via /accept/eth, sweeping ETH into USDC on the same day locks your USD cost basis immediately."),
    "If you also hold ETH, sweeping it into USDC on the same day locks your USD cost basis immediately."
  );
  const links = JSON.stringify([
    { label: "Accept USDT Payments", href: "/accept/usdt" },
    { label: "Accept EURC Payments", href: "/accept/eurc" },
    { label: "Stablecoins vs. Cards", href: "/compare/crypto-vs-cards-and-wires" },
  ]);
  const [change] = correctContentRow({ id: "guide_2", related_links_json: links });
  assert.deepEqual(JSON.parse(change.corrected), [
    { label: "Accept USDT Payments", href: "/accept/usdt" },
    { label: "Stablecoins vs. Cards", href: "/compare/crypto-vs-cards-and-wires" },
  ]);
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
  assert.equal(parsed[0].answer, "Payments undergo automated sanctions/exploit screening, see EURC.");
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
