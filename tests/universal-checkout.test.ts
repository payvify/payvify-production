import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  candidateRails,
  describeCustomerChoice,
  isCustomerRailInvoice,
  isRailLocked,
  tokenStandardFor,
} from "../src/lib/invoice-rail";
import { CreateInvoiceSchema, type CustomerRailOption } from "../src/lib/invoices";
import { getInvoiceVerificationWindow } from "../src/lib/invoice-settlement";
import { formatInvoiceCreatedLines, formatInvoiceExpiredLines } from "../src/lib/telegram-notify";
import { RailSelector, type RailChoiceInvoice } from "../src/components/RailSelector";
import { AmountDueLine } from "../src/components/CheckoutSafety";
import { CheckoutClient, type CheckoutInvoiceData } from "../src/components/CheckoutClient";
import { getDictionary } from "../src/i18n";
import type { InvoiceRow } from "../src/lib/db";

const text = (html: string) =>
  html
    .replace(/<!-- -->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;

// ---------------------------------------------------------------------------
// What a customer may be offered
// ---------------------------------------------------------------------------

test("every mainnet pair, in display order, and never a testnet", () => {
  const all = candidateRails({});
  assert.equal(all.length, 22, "stablecoins, EURC, SOL, BTC, LTC, DOGE, TRON USDT and TRX, and the native ETH, POL and BNB");
  assert.deepEqual(all[0], { network: "base", currency: "USDC" });
  assert.deepEqual(all[all.length - 1], { network: "tron", currency: "TRX" });
  assert.deepEqual(
    all.filter((r) => ["bitcoin", "litecoin", "dogecoin", "tron"].includes(r.network)),
    [
      { network: "bitcoin", currency: "BTC" },
      { network: "litecoin", currency: "LTC" },
      { network: "dogecoin", currency: "DOGE" },
      { network: "tron", currency: "USDT" },
      { network: "tron", currency: "TRX" },
    ]
  );
  assert.equal(all.some((r) => r.network === "base_sepolia"), false);
});

test("the merchant's limits narrow the offer", () => {
  assert.deepEqual(
    candidateRails({ currency: "USDC" }).map((r) => r.network),
    ["base", "polygon", "arbitrum", "bsc", "solana"]
  );
  assert.deepEqual(
    candidateRails({ currency: "USDT" }).map((r) => r.network),
    ["base", "polygon", "arbitrum", "bsc", "solana", "tron"]
  );
  assert.equal(tokenStandardFor("tron", "USDT"), "TRC-20");
  assert.equal(tokenStandardFor("tron", "TRX"), "Native TRX");
  assert.equal(tokenStandardFor("litecoin", "LTC"), "Native LTC");
  assert.deepEqual(candidateRails({ currency: "EURC" }).map((r) => r.network), ["base", "solana"]);
  assert.deepEqual(candidateRails({ network: "solana" }).map((r) => r.currency), ["USDC", "USDT", "EURC", "SOL"]);
  assert.deepEqual(candidateRails({ currency: "ETH" }).map((r) => r.network), ["base", "arbitrum"]);
  assert.deepEqual(candidateRails({ network: "bsc" }).map((r) => r.currency), ["USDC", "USDT", "BNB"]);
  assert.equal(tokenStandardFor("polygon", "POL"), "Native POL");
  assert.deepEqual(candidateRails({ network: "bitcoin", currency: "USDC" }), []);
});

test("a row without network and coin is recognised as waiting for the customer", () => {
  assert.equal(isRailLocked({ network: null, currency: null }), false);
  assert.equal(isRailLocked({ network: "base", currency: null }), false);
  assert.equal(isRailLocked({ network: "base", currency: "USDC" }), true);
  assert.equal(isCustomerRailInvoice({ customer_rail: 1 }), true);
  assert.equal(isCustomerRailInvoice({ customer_rail: 0 }), false);
  assert.equal(isCustomerRailInvoice({}), false, "rows from before the change");
});

test("labels for lists and notifications", () => {
  assert.equal(describeCustomerChoice({}), "Network and coin chosen by the customer");
  assert.equal(describeCustomerChoice({ currency: "USDC" }), "USDC, network chosen by the customer");
  assert.equal(describeCustomerChoice({ network: "solana" }), "Coin chosen by the customer, on Solana Mainnet");
  assert.equal(tokenStandardFor("bsc", "USDT"), "BEP-20");
});

test("network and currency are optional in the API; a wrong pair is still refused", () => {
  const base = { amount: 25, order_id: "ORD-1" };
  assert.equal(CreateInvoiceSchema.safeParse(base).success, true, "both left out");
  assert.equal(CreateInvoiceSchema.safeParse({ ...base, currency: "USDC" }).success, true, "coin only");
  assert.equal(CreateInvoiceSchema.safeParse({ ...base, network: "solana" }).success, true, "network only");
  assert.equal(CreateInvoiceSchema.safeParse({ ...base, network: "base", currency: "USDC" }).success, true);
  assert.equal(CreateInvoiceSchema.safeParse({ ...base, network: "base", currency: "SOL" }).success, false);
  assert.equal(CreateInvoiceSchema.safeParse({ ...base, network: "tron", currency: "USDT" }).success, true);
  assert.equal(CreateInvoiceSchema.safeParse({ ...base, network: "tron", currency: "USDC" }).success, false, "no USDC on TRON");
  assert.equal(CreateInvoiceSchema.safeParse({ ...base, network: "monero" }).success, false);
});

test("no payment is looked for before the customer chooses", () => {
  const pending = { status: "pending" as const, expires_at: new Date(Date.now() + 60_000).toISOString(), allow_open_amount: 0 };
  assert.equal(getInvoiceVerificationWindow({ ...pending, network: null }), "closed");
  assert.equal(getInvoiceVerificationWindow({ ...pending, network: "base" }), "open");
  assert.equal(getInvoiceVerificationWindow(pending), "open", "callers that do not pass the network");
});

// ---------------------------------------------------------------------------
// Telegram texts
// ---------------------------------------------------------------------------

const universalRow = {
  id: "inv_universal0000000001",
  order_id: "ORD-9",
  base_amount: 25,
  pay_amount: "0.00",
  currency: null,
  network: null,
  allow_open_amount: 0,
  expires_at: "2026-11-30T10:00:00.000Z",
  customer_rail: 1,
  rail_network_filter: null,
  rail_currency_filter: null,
  amount_currency: "USD",
  requested_amount: 25,
} as unknown as InvoiceRow;

test("Telegram: an invoice left to the customer", () => {
  const created = formatInvoiceCreatedLines(universalRow, "Shop").join("\n");
  assert.match(created, /Amount: USD 25\.00 \(Network and coin chosen by the customer\)/);
  assert.doesNotMatch(created, /null/);
  const eur = formatInvoiceCreatedLines({ ...universalRow, amount_currency: "EUR", requested_amount: 20, rail_currency_filter: "EURC" } as InvoiceRow, "Shop").join("\n");
  assert.match(eur, /Amount: EUR 20\.00 \(about USD 25\.00\) \(EURC, network chosen by the customer\)/);
  const open = formatInvoiceCreatedLines({ ...universalRow, allow_open_amount: 1 } as InvoiceRow, "Shop").join("\n");
  assert.match(open, /Amount: entered by the customer \(Network and coin chosen by the customer\)/);
  const expired = formatInvoiceExpiredLines(universalRow, "Shop").join("\n");
  assert.doesNotMatch(expired, /null|undefined/);
});

// ---------------------------------------------------------------------------
// The customer's screens
// ---------------------------------------------------------------------------

const option = (o: Partial<CustomerRailOption>): CustomerRailOption => ({
  network: "base",
  currency: "USDC",
  network_name: "Base Mainnet",
  token_standard: "ERC-20",
  gas_symbol: "ETH",
  finality_label: "~2.0s",
  network_fee_label: "$0.004",
  pay_amount: "25.00",
  pay_amount_exact: true,
  available: true,
  reason: null,
  ...o,
});

const choice: RailChoiceInvoice = {
  invoice_id: "inv_universal0000000001",
  order_id: "ORD-9",
  description: "Logo design",
  merchant_name: "Test Store",
  status: "pending",
  base_amount: 25,
  amount_currency: "USD",
  requested_amount: 25,
  allow_open_amount: false,
  expires_at: new Date(Date.now() + 25 * 60_000).toISOString(),
};

test("selector: networks first, with standard, gas coin and speed", () => {
  const page = text(
    renderToStaticMarkup(
      createElement(RailSelector, {
        invoice: choice,
        options: [
          option({}),
          option({ currency: "USDT" }),
          option({ network: "solana", network_name: "Solana Mainnet", token_standard: "SPL token", gas_symbol: "SOL", finality_label: "~0.4s" }),
          option({ network: "solana", currency: "SOL", network_name: "Solana Mainnet", token_standard: "Native SOL", gas_symbol: "SOL", pay_amount: "0.3544", pay_amount_exact: false }),
          option({ network: "bitcoin", currency: "BTC", network_name: "Bitcoin Mainnet", token_standard: "Native BTC", gas_symbol: "BTC", available: false, reason: "Not available at the moment" }),
        ],
      })
    )
  );
  assert.match(page, /Amount due: \$25\.00 USD/);
  assert.match(page, /1\. Choose a network/);
  assert.match(page, /Base Mainnet ERC-20 · network fee paid in ETH/);
  assert.match(page, /Solana Mainnet SPL token \/ Native SOL · network fee paid in SOL/);
  assert.match(page, /Bitcoin Mainnet .*Not available at the moment/);
  assert.doesNotMatch(page, /2\. Choose a coin/, "the coin step follows the network");
  assert.match(page, /Logo design/);
  assert.equal(EMOJI.test(page), false);
});

test("selector: a single network opens its coins at once", () => {
  const page = text(
    renderToStaticMarkup(
      createElement(RailSelector, {
        invoice: choice,
        options: [
          option({ network: "solana", currency: "USDC", network_name: "Solana Mainnet", token_standard: "SPL token" }),
          option({ network: "solana", currency: "SOL", network_name: "Solana Mainnet", token_standard: "Native SOL", pay_amount: "0.3544", pay_amount_exact: false }),
        ],
      })
    )
  );
  assert.match(page, /2\. Choose a coin on Solana Mainnet/);
  assert.match(page, /Send 25\.00 USDC/);
  assert.match(page, /About 0\.3544 SOL/);
  assert.match(page, /At the current price; fixed when you choose it\./);
});

test("selector: expired, nothing available, and an open amount", () => {
  const expired = text(renderToStaticMarkup(createElement(RailSelector, { invoice: { ...choice, status: "expired" }, options: [option({})] })));
  assert.match(expired, /This invoice has expired without a payment/);
  assert.doesNotMatch(expired, /Choose a network/);
  const empty = text(renderToStaticMarkup(createElement(RailSelector, { invoice: choice, options: [] })));
  assert.match(empty, /No payment network is available for this invoice at the moment/);
  const open = text(renderToStaticMarkup(createElement(RailSelector, { invoice: { ...choice, allow_open_amount: true }, options: [option({ pay_amount: null })] })));
  assert.match(open, /You enter the amount after choosing how to pay/);
});

test("amount due stated in euros shows the euros first", () => {
  const page = text(renderToStaticMarkup(createElement(AmountDueLine, { amountUsd: 23.41, amountEur: 20 })));
  assert.match(page, /Amount due: €20\.00 EUR \(equivalent of \$23\.41 USD\)/);
});

// ---------------------------------------------------------------------------
// The checkout after the choice
// ---------------------------------------------------------------------------

const locked: CheckoutInvoiceData = {
  invoice_id: "inv_universal0000000001",
  order_id: "ORD-9",
  description: null,
  allow_open_amount: false,
  customer_rail: true,
  merchant_name: "Test Store",
  status: "pending",
  base_amount: 25,
  pay_amount: "25.00",
  pay_amount_units: "25000000",
  fee_percent: 0.5,
  fee_amount: "0.125",
  merchant_amount: "24.875",
  currency: "USDC",
  network: "base",
  payment_family: "evm",
  network_name: "Base Mainnet",
  chain_id: 8453,
  chain_id_hex: "0x2105",
  rpc_url: "https://mainnet.base.org",
  explorer_url: "https://basescan.org",
  is_testnet: false,
  confirmations_required: 2,
  token_address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  token_decimals: 6,
  settlement_mode: "router_split",
  merchant_wallet: "0x9a96684E88aa5acE97bf304F72D5ea89b269D2B7",
  router_address: "0x2B2fe42B69e0F9721884C86b7733A86Fad325988",
  invoice_bytes32: "0x" + "11".repeat(32),
  tx_hash: null,
  tx_explorer_url: null,
  payer_wallet: null,
  confirmations: 0,
  success_url: null,
  paid_at: null,
  expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
  created_at: new Date().toISOString(),
};
const renderCheckout = (invoice: CheckoutInvoiceData) =>
  text(renderToStaticMarkup(createElement(CheckoutClient, { initialInvoice: invoice, dict: getDictionary("en") })));

test("the customer can go back to the choice until a payment is in", () => {
  const page = renderCheckout(locked);
  assert.match(page, /You chose USDC on Base Mainnet\./);
  assert.match(page, /Change network or coin/);
  assert.doesNotMatch(renderCheckout({ ...locked, tx_hash: "0x" + "ab".repeat(32), status: "confirming" }), /Change network or coin/);
  assert.doesNotMatch(renderCheckout({ ...locked, customer_rail: false }), /Change network or coin/, "a fixed invoice has no such button");
});

test("live-priced coins are quoted in whole base units", async () => {
  const { quoteUnits } = await import("../src/lib/price-feed");
  // BTC and SOL keep their full precision, exactly as before.
  assert.deepEqual(quoteUnits(25, 100_000, "BTC"), { payAmountUnits: 25000n, payAmountFormatted: "0.00025" });
  assert.equal(quoteUnits(25, 150, "SOL").payAmountUnits, 166666667n);
  // The 18-decimal coins are quoted to 8 decimals: an amount a person can type.
  const eth = quoteUnits(25, 3000, "ETH");
  assert.equal(eth.payAmountFormatted, "0.00833333");
  assert.equal(eth.payAmountUnits, 8333330000000000n);
  assert.equal(quoteUnits(1_000_000, 0.2, "POL").payAmountFormatted, "5000000");
  // Never below the smallest amount.
  assert.equal(quoteUnits(0.0000001, 100_000, "BTC").payAmountUnits, 1000n);
});
