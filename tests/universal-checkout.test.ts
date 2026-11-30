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
  const { quoteUnits, isBelowCoinMinimum } = await import("../src/lib/price-feed");
  // BTC and SOL keep their full precision, exactly as before.
  assert.deepEqual(quoteUnits(25, 100_000, "BTC"), { payAmountUnits: 25000n, payAmountFormatted: "0.00025" });
  assert.equal(quoteUnits(25, 150, "SOL").payAmountUnits, 166666667n);
  // The 18-decimal coins are quoted to 8 decimals: an amount a person can type.
  const eth = quoteUnits(25, 3000, "ETH");
  assert.equal(eth.payAmountFormatted, "0.00833333");
  assert.equal(eth.payAmountUnits, 8333330000000000n);
  assert.equal(quoteUnits(1_000_000, 0.2, "POL").payAmountFormatted, "5000000");
  // The quote itself never goes below the smallest amount, but an invoice for
  // less than that is refused rather than charged the minimum.
  assert.equal(quoteUnits(0.0000001, 100_000, "BTC").payAmountUnits, 1000n);
  assert.equal(isBelowCoinMinimum(0.0000001, 100_000, "BTC"), true);
  assert.equal(isBelowCoinMinimum(0.5, 0.25, "TRX"), false, "2 TRX is above the 1 TRX minimum");
});

// ---------------------------------------------------------------------------
// Coins switched off, per-coin limits and the fee-balance gate
// ---------------------------------------------------------------------------

test("a coin switched off is refused with its own code and message", async () => {
  const { CheckoutPausedError, coinPausedMessage, invoiceErrorResponse } = await import("../src/lib/invoices");
  assert.equal(
    coinPausedMessage("DOGE", "Dogecoin Mainnet"),
    "DOGE on Dogecoin Mainnet is paused by the platform. Choose another coin."
  );
  const err = new CheckoutPausedError(coinPausedMessage("TRX", "TRON Mainnet"), "COIN_PAUSED");
  assert.equal(err.statusCode, 503);
  assert.deepEqual(invoiceErrorResponse(err, "x"), {
    status: 503,
    body: { error: "TRX on TRON Mainnet is paused by the platform. Choose another coin.", code: "COIN_PAUSED" },
  });
});

test("per-coin limits: the messages name the limit, the coin and the network", async () => {
  const { railLimitViolation, noRailFitsAmount, formatUsdLimit } = await import("../src/lib/invoices");
  const below = railLimitViolation({ amountUsd: 5, minUsd: 10, maxUsd: 50_000, currency: "BTC", networkName: "Bitcoin Mainnet" });
  assert.equal(below?.message, "This amount is below the $10.00 minimum for BTC on Bitcoin Mainnet.");
  assert.equal(below?.code, "AMOUNT_BELOW_RAIL_MINIMUM");
  assert.equal(below?.statusCode, 400);
  const above = railLimitViolation({ amountUsd: 60_000, minUsd: 10, maxUsd: 50_000, currency: "BTC", networkName: "Bitcoin Mainnet" });
  assert.equal(above?.message, "This amount is above the $50,000.00 maximum for BTC on Bitcoin Mainnet.");
  assert.equal(above?.code, "AMOUNT_ABOVE_RAIL_MAXIMUM");
  assert.equal(railLimitViolation({ amountUsd: 10, minUsd: 10, maxUsd: 10, currency: "BTC", networkName: "x" }), null, "limits are inclusive");
  assert.equal(formatUsdLimit(1_000_000), "$1,000,000.00");

  // Customer's choice: when no coin fits, one rail keeps its own message.
  assert.equal(noRailFitsAmount([below!]).message, below!.message);
  assert.equal(noRailFitsAmount([below!, below!]).code, "AMOUNT_BELOW_RAIL_MINIMUM");
  assert.match(noRailFitsAmount([above!, above!]).message, /above the maximum of every network and coin/);
  assert.equal(noRailFitsAmount([below!, above!]).code, "AMOUNT_OUTSIDE_RAIL_LIMITS");
});

test("errors reach the API with a status, a reason and a code, and never with server internals", async () => {
  const { InvoiceLimitError, invoiceErrorResponse } = await import("../src/lib/invoices");
  const { CoinAmountTooSmallError } = await import("../src/lib/price-feed");
  const { FeeBalanceDueError } = await import("../src/lib/fee-ledger");

  assert.deepEqual(invoiceErrorResponse(new InvoiceLimitError("Too small.", "AMOUNT_BELOW_RAIL_MINIMUM"), "x"), {
    status: 400,
    body: { error: "Too small.", code: "AMOUNT_BELOW_RAIL_MINIMUM" },
  });
  const tooSmall = invoiceErrorResponse(new CoinAmountTooSmallError("DOGE", 0.2083), "x");
  assert.deepEqual(tooSmall, {
    status: 400,
    body: {
      error: "This amount is too small to pay in DOGE (minimum 1 DOGE, about $0.21).",
      code: "AMOUNT_BELOW_COIN_MINIMUM",
    },
  });
  assert.equal(invoiceErrorResponse(new FeeBalanceDueError("Paused."), "x").body.code, "FEE_BALANCE_DUE");
  assert.deepEqual(invoiceErrorResponse(new Error("Minimum invoice amount is $0.50."), "x"), {
    status: 400,
    body: { error: "Minimum invoice amount is $0.50." },
  });

  const originalError = console.error;
  console.error = () => {};
  try {
    const pg = Object.assign(new Error('relation "invoices" does not exist'), { severity: "ERROR", code: "42P01" });
    assert.deepEqual(invoiceErrorResponse(pg, "x"), {
      status: 500,
      body: { error: "The invoice could not be processed right now. Try again in a moment." },
    });
    const net = Object.assign(new Error("connect ECONNREFUSED 10.0.0.1:5432"), { code: "ECONNREFUSED", errno: -111, syscall: "connect" });
    assert.equal(invoiceErrorResponse(net, "x").status, 500);
    assert.doesNotMatch(JSON.stringify(invoiceErrorResponse(net, "x")), /10\.0\.0\.1/);
  } finally {
    console.error = originalError;
  }
});

test("a rail paused by the fee balance reaches the API naming the account's own limit", async () => {
  const { invoiceErrorResponse } = await import("../src/lib/invoices");
  const { FeeBalanceDueError, feeBalanceDueMessage } = await import("../src/lib/fee-ledger");
  assert.deepEqual(
    invoiceErrorResponse(
      new FeeBalanceDueError(feeBalanceDueMessage({ network: "tron", balanceUsd: 26, limitUsd: 25 })),
      "x"
    ),
    {
      status: 400,
      body: {
        error:
          "TRON payments are paused for this store: its Payvify fee balance has reached $26.00 (limit $25.00). The store owner can pay the balance from the dashboard to turn them back on.",
        code: "FEE_BALANCE_DUE",
      },
    }
  );
});

test("offers leave out exactly the rails the fee-balance gate would refuse", async () => {
  const { isRailPausedByFeeBalance } = await import("../src/lib/invoices");
  const { isFeeUncollectableRail } = await import("../src/lib/fee-ledger");
  const merchant = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
  const base = {
    blocked: true,
    network: "tron",
    family: "tron" as const,
    resolvedMode: "direct_p2p" as const,
    platformFeePercent: 0.5,
    merchantWallet: merchant,
    treasuryWallet: "",
  };
  assert.equal(isRailPausedByFeeBalance(base), true);
  assert.equal(isRailPausedByFeeBalance({ ...base, blocked: false }), false, "under the limit nothing is paused");
  assert.equal(isRailPausedByFeeBalance({ ...base, treasuryWallet: merchant }), false, "the platform's own store owes nothing");
  assert.equal(isRailPausedByFeeBalance({ ...base, platformFeePercent: 0 }), false, "no fee, nothing owed");
  const evmRouter = { ...base, network: "base", family: "evm" as const, resolvedMode: "router_split" as const, merchantWallet: "0x9a96684E88aa5acE97bf304F72D5ea89b269D2B7" };
  assert.equal(isRailPausedByFeeBalance(evmRouter), isFeeUncollectableRail(evmRouter));
  assert.equal(isRailPausedByFeeBalance(evmRouter), false, "the router takes the fee on-chain");
  const bitcoinSplit = { ...base, network: "bitcoin", family: "bitcoin" as const, resolvedMode: "router_split" as const, merchantWallet: "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4" };
  assert.equal(isRailPausedByFeeBalance(bitcoinSplit), true, "a QR or exchange payment carries no fee output");
});

test("the checkout explains a coin that cannot be chosen for this amount", () => {
  const page = text(
    renderToStaticMarkup(
      createElement(RailSelector, {
        invoice: choice,
        options: [
          option({}),
          option({ network: "bitcoin", currency: "BTC", network_name: "Bitcoin Mainnet", token_standard: "Native BTC", gas_symbol: "BTC", available: false, reason: "Not available for this amount" }),
          option({ network: "dogecoin", currency: "DOGE", network_name: "Dogecoin Mainnet", token_standard: "Native DOGE", gas_symbol: "DOGE", available: false, reason: "Amount too small for this coin" }),
          option({ network: "tron", currency: "TRX", network_name: "TRON Mainnet", token_standard: "Native TRX", gas_symbol: "TRX", available: false, reason: "Paused at the moment" }),
        ],
      })
    )
  );
  assert.match(page, /Bitcoin Mainnet .*Not available for this amount/);
  assert.match(page, /Dogecoin Mainnet .*Amount too small for this coin/);
  assert.match(page, /TRON Mainnet .*Paused at the moment/);
  assert.doesNotMatch(page, /fee balance/i, "nothing about the store's account");
});

// ---------------------------------------------------------------------------
// Paying the fee balance (contract C3)
// ---------------------------------------------------------------------------

test("fee payments: the coins per network", async () => {
  const { FEE_SETTLEMENT_RAILS } = await import("../src/lib/invoices");
  assert.deepEqual(
    FEE_SETTLEMENT_RAILS.map((r) => `${r.network}:${r.currencies.join("/")}`),
    ["base:USDC/USDT", "polygon:USDC/USDT", "arbitrum:USDC/USDT", "bsc:USDC/USDT", "solana:USDC/USDT", "tron:USDT"]
  );
});

test("fee payments: only open networks with a real platform address, and open coins", async () => {
  const { listFeeSettlementOptions } = await import("../src/lib/invoices");
  const { buildResolvedConfig } = await import("../src/lib/runtime-config");
  const evm = "0x9a96684E88aa5acE97bf304F72D5ea89b269D2B7";
  const cfg = buildResolvedConfig(
    {
      id: 1,
      fee_percent: 0.5,
      promo_zero_fee: 0,
      treasury_base: evm,
      treasury_polygon: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      treasury_arbitrum: evm,
      treasury_bsc: evm,
      treasury_base_sepolia: "",
      router_base: "",
      router_polygon: "",
      router_arbitrum: "",
      router_bsc: "",
      router_base_sepolia: "",
      updated_at: "2026-11-30T00:00:00.000Z",
    },
    {
      enabled_chains_json: '["base","polygon","arbitrum","bsc","solana","bitcoin"]',
      chain_enabled_bsc: "false",
      treasury_solana_address: "",
      treasury_tron_address: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
      disabled_rails_json: '["arbitrum:USDT"]',
    }
  );
  const saved = globalThis.__payvifyRuntimeConfigCache;
  globalThis.__payvifyRuntimeConfigCache = { expiresAt: Date.now() + 60_000, data: cfg };
  try {
    const options = await listFeeSettlementOptions();
    assert.deepEqual(options, [
      { network: "base", network_name: "Base Mainnet", currencies: ["USDC", "USDT"] },
      { network: "arbitrum", network_name: "Arbitrum One", currencies: ["USDC"] },
      { network: "tron", network_name: "TRON Mainnet", currencies: ["USDT"] },
    ]);
  } finally {
    globalThis.__payvifyRuntimeConfigCache = saved;
  }
});
