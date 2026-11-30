import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CheckoutClient, type CheckoutInvoiceData } from "../src/components/CheckoutClient";
import { tokenStandardFor } from "../src/components/CheckoutSafety";
import { getDictionary } from "../src/i18n";
import {
  convertUsd,
  formatFiatAmount,
  mergeUsdRates,
  sanitizeUsdRates,
} from "../src/lib/fiat-rates";

// ---------------------------------------------------------------------------
// Exchange rates for display
// ---------------------------------------------------------------------------

test("a rate source with an implausible euro rate is rejected as a whole", () => {
  assert.equal(sanitizeUsdRates({ EUR: "91.4", GBP: "0.76" }), null);
  assert.equal(sanitizeUsdRates({ GBP: "0.76" }), null, "no euro rate at all");
  assert.equal(sanitizeUsdRates(null), null);
  const ok = sanitizeUsdRates({ EUR: "0.914", GBP: 0.763, RUB: "82.25", JPY: "abc", RON: -4, XYZ: 3 });
  assert.deepEqual(ok, { USD: 1, EUR: 0.914, GBP: 0.763, RUB: 82.25 });
});

test("sources are merged currency by currency, first source wins", () => {
  const merged = mergeUsdRates([{ USD: 1, EUR: 0.91 }, { USD: 1, EUR: 0.95, RUB: 82, AED: 3.67 }, null]);
  assert.deepEqual(merged, { USD: 1, EUR: 0.91, RUB: 82, AED: 3.67 });
  assert.equal(mergeUsdRates([null, null]), null);
});

test("amounts are converted only when a rate exists, and formatted per currency", () => {
  const rates = { USD: 1, EUR: 0.914, JPY: 159.54 };
  assert.equal(convertUsd(10, "USD", null), 10);
  assert.equal(convertUsd(10, "EUR", rates), 9.14);
  assert.equal(convertUsd(10, "RUB", rates), null, "no rate means no conversion, never a guess");
  assert.equal(convertUsd(10, "EUR", null), null);
  assert.equal(formatFiatAmount(9.14, "EUR"), "€9.14");
  assert.equal(formatFiatAmount(1595.4, "JPY"), "¥1,595");
  assert.equal(formatFiatAmount(1234.5, "USD"), "$1,234.50");
  assert.equal(formatFiatAmount(10, "RON"), "lei 10.00");
});

test("token standard labels match how wallets and exchanges name the network", () => {
  assert.equal(tokenStandardFor("base", "USDC"), "ERC-20");
  assert.equal(tokenStandardFor("polygon", "USDT"), "ERC-20");
  assert.equal(tokenStandardFor("arbitrum", "USDC"), "ERC-20");
  assert.equal(tokenStandardFor("bsc", "USDT"), "BEP-20");
  assert.equal(tokenStandardFor("solana", "USDC"), "SPL token");
  assert.equal(tokenStandardFor("solana", "SOL"), "Native SOL");
  assert.equal(tokenStandardFor("bitcoin", "BTC"), "Native BTC");
});

// ---------------------------------------------------------------------------
// The checkout page, rendered the way the server renders it
// ---------------------------------------------------------------------------

const base: CheckoutInvoiceData = {
  invoice_id: "inv_0123456789abcdef0123",
  order_id: "ORDER-42",
  description: null,
  allow_open_amount: false,
  merchant_name: "Test Store",
  status: "pending",
  base_amount: 25,
  pay_amount: "25.00",
  pay_amount_units: "25000000",
  fee_percent: 0.5,
  fee_amount: "0.125",
  merchant_amount: "24.875",
  merchant_amount_units: "24875000",
  fee_amount_units: "125000",
  merchant_pay_amount: "24.875",
  fee_pay_amount: "0.125",
  currency: "USDC",
  network: "base",
  payment_family: "evm",
  network_name: "Base Mainnet",
  chain_id: 8453,
  chain_id_hex: "0x2105",
  chain_label: "Chain ID 8453",
  rpc_url: "https://mainnet.base.org",
  rpc_urls: ["https://mainnet.base.org"],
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

const render = (invoice: CheckoutInvoiceData) =>
  renderToStaticMarkup(createElement(CheckoutClient, { initialInvoice: invoice, dict: getDictionary("en") }))
    .replace(/<!-- -->/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&");
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;

test("router invoice: the warning names the network and says an exchange cannot pay it", () => {
  const page = text(render(base));
  assert.match(page, /Send 25\.00 USDC \(equivalent of \$25\.00 USD\)/);
  assert.match(page, /Selected network: Base Mainnet \(ERC-20\)/);
  assert.match(page, /send only USDC on Base Mainnet \(ERC-20\)/);
  assert.match(page, /A withdrawal from an exchange cannot pay it/);
  assert.match(page, /Keep a little ETH in the sending wallet/);
  assert.match(page, /Non-custodial router contract 0x2B2fe4/);
  assert.doesNotMatch(page, /I confirm I am sending/, "a router invoice has no manual transfer to confirm");
  assert.doesNotMatch(page, /Verified/);
  assert.doesNotMatch(page, /cannot be recovered/);
  assert.match(page, /1\. Awaiting payment/);
  assert.match(page, /4\. Payment confirmed/);
  assert.equal(EMOJI.test(page), false);
});

test("direct transfer: exact amount, exchange fee advice, and the confirmation before the address", () => {
  const html = render({ ...base, settlement_mode: "direct_p2p", router_address: null, fee_percent: 0, pay_amount: "25.0031" });
  const page = text(html);
  assert.match(page, /Send exactly 25\.0031 USDC/);
  assert.match(page, /add the exchange's withdrawal fee/);
  assert.match(page, /I confirm I am sending USDC on Base Mainnet/);
  assert.match(page, /Tick the confirmation above to show the payment details/);
  assert.match(html, /blur-sm/, "the address and QR start hidden");
  assert.doesNotMatch(page, /router contract 0x/);
});

test("Bitcoin: the wallet fee note instead of the gas note, details behind the confirmation", () => {
  const page = text(render({
    ...base,
    network: "bitcoin",
    payment_family: "bitcoin",
    network_name: "Bitcoin Mainnet",
    chain_label: "UTXO Mainnet",
    currency: "BTC",
    pay_amount: "0.00041800",
    pay_amount_units: "41800",
    settlement_mode: "direct_p2p",
    router_address: null,
    explorer_url: "https://mempool.space",
    merchant_wallet: "bc1qexampleexampleexampleexampleexample0",
  }));
  assert.match(page, /Selected network: Bitcoin Mainnet \(Native BTC\)/);
  assert.match(page, /Your wallet adds the Bitcoin network fee on top/);
  assert.doesNotMatch(page, /Keep a little BTC/);
  assert.match(page, /I confirm I am sending BTC on Bitcoin Mainnet/);
  assert.match(page, /41,800 sats/);
});

test("amounts made unique are shown to the payer exactly as they are expected", () => {
  // Bitcoin: one satoshi added to the quote, shown to the last satoshi.
  const btc = text(render({
    ...base,
    network: "bitcoin",
    payment_family: "bitcoin",
    network_name: "Bitcoin Mainnet",
    chain_label: "UTXO Mainnet",
    currency: "BTC",
    pay_amount: "0.00041801",
    pay_amount_units: "41801",
    token_decimals: 8,
    settlement_mode: "direct_p2p",
    router_address: null,
    fee_percent: 0,
    explorer_url: "https://mempool.space",
    merchant_wallet: "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",
  }));
  assert.match(btc, /41,801 sats/);
  assert.match(btc, /0\.00041801 BTC/);
  // USDT on TRON: four decimals, as for every direct stablecoin transfer.
  const tron = text(render({
    ...base,
    network: "tron",
    payment_family: "tron",
    network_name: "TRON Mainnet",
    chain_label: "TRC-20",
    currency: "USDT",
    pay_amount: "25.0031",
    pay_amount_units: "25003100",
    settlement_mode: "direct_p2p",
    router_address: null,
    fee_percent: 0,
    token_address: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
    explorer_url: "https://tronscan.org",
    merchant_wallet: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
  }));
  assert.match(tron, /Send exactly 25\.0031 USDT/);
  assert.doesNotMatch(tron, /25\.00 USDT/, "never the rounded amount, which would not match");
});

test("Solana: SPL label, SOL gas, and the signature advice for exchange payments", () => {
  const page = text(render({
    ...base,
    network: "solana",
    payment_family: "solana",
    network_name: "Solana Mainnet",
    chain_label: "Mainnet-Beta",
    currency: "USDT",
    router_address: null,
    explorer_url: "https://solscan.io",
    treasury_wallet: "45175C38TCwUa9JxhVWZV2Ao7M1owZorfg5XReEqkmGX",
    merchant_wallet: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
  }));
  assert.match(page, /Selected network: Solana Mainnet \(SPL token\)/);
  assert.match(page, /Keep a little SOL/);
  assert.match(page, /paste the transaction signature/);
});

test("EURC: the euro line stays and the payment line uses the euro amount", () => {
  const page = text(render({ ...base, currency: "EURC", pay_amount: "250.00", base_amount: 273.46 }));
  assert.match(page, /Send 250\.00 EURC \(equivalent of \$273\.46 USD\)/);
  assert.match(page, /1 EURC = 1 euro/);
});

test("states after payment: no warning, the right progress stage", () => {
  const confirming = text(render({ ...base, status: "confirming", confirmations: 1, tx_hash: "0x" + "ab".repeat(32) }));
  assert.doesNotMatch(confirming, /Selected network:/, "the warning is for paying, not for waiting");
  assert.match(confirming, /Amount: 25\.00 USDC/);
  const paid = text(render({ ...base, status: "paid", confirmations: 3, tx_hash: "0x" + "ab".repeat(32), paid_at: new Date().toISOString() }));
  assert.match(paid, /Paid 25\.00 USDC \(equivalent of \$25\.00 USD\)/);
  assert.doesNotMatch(paid, /Selected network:/);
});

test("an open-amount link shows no warning until the amount is fixed", () => {
  const page = text(render({ ...base, allow_open_amount: true, pay_amount: "0", base_amount: 0 }));
  assert.doesNotMatch(page, /Selected network:/);
});
