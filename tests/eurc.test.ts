import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALL_SUPPORTED_NETWORKS,
  BASE_EURC_ADDRESS,
  SOLANA_EURC_MINT,
  getStablecoinPeg,
} from "../src/lib/chain-constants";
import { isPlausibleEurUsd } from "../src/lib/price-feed";
import { BaseCreateInvoiceSchema, resolveInvoiceAmounts } from "../src/lib/invoices";
import { buildSolanaPaymentTransaction } from "../src/lib/solana-payment-tx";

test("EURC is offered only where Circle issues it", () => {
  const offering = Object.entries(ALL_SUPPORTED_NETWORKS)
    .filter(([, net]) => net.supportedCurrencies.includes("EURC"))
    .map(([key]) => key)
    .sort();
  assert.deepEqual(offering, ["base", "solana"]);
  // The addresses published in Circle's developer documentation.
  assert.equal(ALL_SUPPORTED_NETWORKS.base.assets.EURC?.address, "0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42");
  assert.equal(BASE_EURC_ADDRESS, "0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42");
  assert.equal(ALL_SUPPORTED_NETWORKS.solana.assets.EURC?.address, "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr");
  assert.equal(SOLANA_EURC_MINT, "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr");
  assert.equal(ALL_SUPPORTED_NETWORKS.base.assets.EURC?.decimals, 6);
  assert.equal(ALL_SUPPORTED_NETWORKS.solana.assets.EURC?.decimals, 6);
  for (const net of ["polygon", "arbitrum", "bsc", "bitcoin"] as const) {
    assert.equal(ALL_SUPPORTED_NETWORKS[net].assets.EURC, undefined);
  }
});

test("each stablecoin knows its own currency", () => {
  assert.equal(getStablecoinPeg("USDC"), "USD");
  assert.equal(getStablecoinPeg("USDT"), "USD");
  assert.equal(getStablecoinPeg("EURC"), "EUR");
  assert.equal(getStablecoinPeg("SOL"), null);
  assert.equal(getStablecoinPeg("BTC"), null);
});

test("an invoice in euros paid in EURC is charged exactly", () => {
  const r = resolveInvoiceAmounts({ currency: "EURC", amount: 250, amountCurrency: "EUR", eurUsdRate: 1.0932 });
  assert.equal(r.pegAmount, 250);
  assert.equal(r.baseAmountUsd, 273.3);
  // Whatever the rate, the payer sends the same euros.
  assert.equal(resolveInvoiceAmounts({ currency: "EURC", amount: 250, amountCurrency: "EUR", eurUsdRate: 1.2 }).pegAmount, 250);
  assert.equal(resolveInvoiceAmounts({ currency: "EURC", amount: 19.999, amountCurrency: "EUR", eurUsdRate: 1.1 }).pegAmount, 20);
});

test("a dollar amount paid in EURC is converted once at the given rate", () => {
  const r = resolveInvoiceAmounts({ currency: "EURC", amount: 100, amountCurrency: "USD", eurUsdRate: 1.25 });
  assert.equal(r.baseAmountUsd, 100);
  assert.equal(r.pegAmount, 80);
  const odd = resolveInvoiceAmounts({ currency: "EURC", amount: 49.95, amountCurrency: "USD", eurUsdRate: 1.0932 });
  assert.equal(odd.pegAmount, 45.69);
});

test("a euro amount can be paid in a dollar coin or a native asset", () => {
  const usdc = resolveInvoiceAmounts({ currency: "USDC", amount: 100, amountCurrency: "EUR", eurUsdRate: 1.1 });
  assert.deepEqual(usdc, { baseAmountUsd: 110, pegAmount: 110 });
  const btc = resolveInvoiceAmounts({ currency: "BTC", amount: 100, amountCurrency: "EUR", eurUsdRate: 1.1 });
  assert.equal(btc.baseAmountUsd, 110);
});

test("dollar invoices in dollar coins are untouched and need no rate", () => {
  assert.deepEqual(resolveInvoiceAmounts({ currency: "USDC", amount: 49.95, amountCurrency: "USD", eurUsdRate: null }), { baseAmountUsd: 49.95, pegAmount: 49.95 });
  assert.deepEqual(resolveInvoiceAmounts({ currency: "SOL", amount: 12, amountCurrency: "USD", eurUsdRate: null }), { baseAmountUsd: 12, pegAmount: 12 });
});

test("without a rate there is no euro invoice", () => {
  assert.throws(() => resolveInvoiceAmounts({ currency: "EURC", amount: 10, amountCurrency: "USD", eurUsdRate: null }), /rate is required/);
  assert.throws(() => resolveInvoiceAmounts({ currency: "USDC", amount: 10, amountCurrency: "EUR", eurUsdRate: 0 }), /rate is required/);
});

test("a broken exchange-rate feed is not believed", () => {
  assert.equal(isPlausibleEurUsd(1.0932), true);
  assert.equal(isPlausibleEurUsd(0.92), true);
  for (const bad of [0, -1, 0.5, 2.4, 109.32, Number.NaN, Infinity, "1.09", null, undefined]) {
    assert.equal(isPlausibleEurUsd(bad), false);
  }
});

test("the invoice schema accepts EURC and a stated amount currency", () => {
  const ok = BaseCreateInvoiceSchema.safeParse({ amount: 50, currency: "EURC", network: "base", order_id: "A1", amount_currency: "EUR" });
  assert.equal(ok.success, true);
  assert.equal(BaseCreateInvoiceSchema.safeParse({ amount: 50, currency: "EURC", network: "base", order_id: "A1" }).success, true);
  assert.equal(BaseCreateInvoiceSchema.safeParse({ amount: 50, currency: "EURC", network: "base", order_id: "A1", amount_currency: "GBP" }).success, false);
  assert.equal(BaseCreateInvoiceSchema.safeParse({ amount: 50, currency: "EURS", network: "base", order_id: "A1" }).success, false);
});

test("a fixed invoice in euros keeps the amount it was asked for (stored and returned)", async () => {
  const { serializeInvoicePublic } = await import("../src/lib/invoices");
  const { buildResolvedConfig } = await import("../src/lib/runtime-config");
  const cfg = buildResolvedConfig(
    {
      id: 1,
      fee_percent: 0.5,
      promo_zero_fee: 0,
      treasury_base: "",
      treasury_polygon: "",
      treasury_arbitrum: "",
      treasury_bsc: "",
      treasury_base_sepolia: "",
      router_base: "",
      router_polygon: "",
      router_arbitrum: "",
      router_bsc: "",
      router_base_sepolia: "",
      updated_at: "2026-11-30T00:00:00.000Z",
    },
    {}
  );
  const saved = globalThis.__payvifyRuntimeConfigCache;
  globalThis.__payvifyRuntimeConfigCache = { expiresAt: Date.now() + 60_000, data: cfg };
  const row = {
    id: "inv_0123456789abcdef0123",
    merchant_id: "m_1",
    order_id: "EU-1",
    description: null,
    allow_open_amount: 0,
    status: "pending",
    base_amount: 273.3,
    pay_amount: "250.0031",
    pay_amount_units: "250003100",
    fee_percent: 0,
    fee_amount: "0.00",
    merchant_amount: "273.3",
    currency: "EURC",
    network: "base",
    token_address: BASE_EURC_ADDRESS,
    token_decimals: 6,
    settlement_mode: "direct_p2p",
    merchant_wallet: "0x9a96684E88aa5acE97bf304F72D5ea89b269D2B7",
    treasury_wallet: "",
    router_address: null,
    invoice_bytes32: "0x" + "11".repeat(32),
    micro_offset: 31,
    tx_hash: null,
    payer_wallet: null,
    confirmations: 0,
    callback_url: null,
    success_url: null,
    metadata_json: null,
    paid_at: null,
    expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
    created_at: new Date().toISOString(),
    created_block: null,
    customer_rail: 0,
    amount_currency: "EUR",
    requested_amount: 250,
  };
  try {
    const pub = await serializeInvoicePublic(row as never, "Shop");
    assert.equal(pub.amount_currency, "EUR");
    assert.equal(pub.requested_amount, 250);
    assert.equal(pub.base_amount, 273.3);
    assert.equal(pub.pay_amount, "250.0031");
    // A row written before the amount was stored reads as dollars, amount unknown.
    const legacy = await serializeInvoicePublic(
      { ...row, amount_currency: undefined, requested_amount: undefined } as never,
      "Shop"
    );
    assert.equal(legacy.amount_currency, "USD");
    assert.equal(legacy.requested_amount, null);
  } finally {
    globalThis.__payvifyRuntimeConfigCache = saved;
  }
});

test("a Solana EURC payment uses the EURC mint and carries both transfers", async () => {
  const tx = await buildSolanaPaymentTransaction({
    payer: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM",
    merchantWallet: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
    treasuryWallet: "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1",
    currency: "EURC",
    tokenMint: SOLANA_EURC_MINT,
    tokenDecimals: 6,
    totalUnits: 250_000_000n,
    merchantUnits: 248_750_000n,
    feeUnits: 1_250_000n,
    reference: null,
    memo: "payvify:inv_eurc",
    recentBlockhash: "GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi",
    lastValidBlockHeight: 1,
  });
  const transfers = tx.instructions.filter((ix) => ix.data.length === 10 && ix.data[0] === 12);
  assert.equal(transfers.length, 2);
  for (const ix of transfers) assert.equal(ix.keys[1].pubkey.toBase58(), SOLANA_EURC_MINT);
});
