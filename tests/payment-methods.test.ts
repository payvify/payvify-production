import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PaymentMethodsPanel } from "../src/components/PaymentMethodsPanel";
import type { PaymentMethod } from "../src/lib/payment-methods";

const text = (html: string) =>
  html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, " ");

const m = (o: Partial<PaymentMethod>): PaymentMethod => ({
  network: "base",
  network_name: "Base Mainnet",
  currency: "USDC",
  token_standard: "ERC-20",
  status: "active",
  fee: "on_chain",
  address_kind: "evm",
  ...o,
});

const methods: PaymentMethod[] = [
  m({}),
  m({ currency: "ETH", token_standard: "Native ETH", fee: "fee_balance" }),
  m({ network: "solana", network_name: "Solana Mainnet", currency: "USDC", token_standard: "SPL token", status: "needs_address", address_kind: "solana" }),
  m({ network: "bitcoin", network_name: "Bitcoin Mainnet", currency: "BTC", token_standard: "Native BTC", status: "needs_address", fee: "fee_balance", address_kind: "bitcoin" }),
  m({ network: "bsc", network_name: "BNB Smart Chain (BSC)", currency: "BNB", token_standard: "Native BNB", status: "paused", fee: "fee_balance" }),
];

test("payment methods: what is active, what is missing and how the fee is taken", () => {
  const page = text(renderToStaticMarkup(createElement(PaymentMethodsPanel, { methods, storeName: "Acme" })));
  assert.match(page, /2 of 5 active/);
  assert.match(page, /Add the missing payout addresses to accept every coin we support\./);
  assert.match(page, /Add Solana address/);
  assert.match(page, /Add Bitcoin address/);
  assert.match(page, /Needs a Solana payout address/);
  assert.match(page, /Paused by Payvify/);
  assert.match(page, /USDC ERC-20 on-chain fee/);
  assert.match(page, /ETH Native ETH fee balance/);
  assert.match(page, /Payments always go straight to your own wallet\./);
});

test("payment methods: everything active", () => {
  const page = text(renderToStaticMarkup(createElement(PaymentMethodsPanel, { methods: [m({}), m({ currency: "USDT" })], storeName: "Acme" })));
  assert.match(page, /2 of 2 active/);
  assert.doesNotMatch(page, /Add .* address/);
});
