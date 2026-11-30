import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PaymentMethodsPanel } from "../src/components/PaymentMethodsPanel";
import { FeeBalanceNotice, type FeeBalanceResponse } from "../src/components/FeeBalanceNotice";
import {
  describeStorePaymentMethods,
  isMethodPausedByFeeBalance,
  resolvePaymentMethodStatus,
  type PaymentMethod,
} from "../src/lib/payment-methods";
import { isFeeUncollectableRail } from "../src/lib/fee-ledger";

const text = (html: string) =>
  html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, " ");
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;

const m = (o: Partial<PaymentMethod>): PaymentMethod => ({
  network: "base",
  network_name: "Base Mainnet",
  currency: "USDC",
  token_standard: "ERC-20",
  status: "active",
  fee: "on_chain",
  address_kind: "evm",
  min_usd: 0.5,
  max_usd: 1_000_000,
  fee_percent: 0.5,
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
  assert.match(page, /Add a payout address/);
  assert.match(page, /Paused by the platform/);
  assert.match(page, /USDC ERC-20 on-chain fee 0\.5%/);
  assert.match(page, /ETH Native ETH fee balance 0\.5%/);
  assert.match(page, /Payments always go straight to your own wallet\./);
  assert.doesNotMatch(page, /Paused by Payvify/);
  assert.equal(EMOJI.test(page), false);
});

test("payment methods: the button names the address it asks for", () => {
  const html = renderToStaticMarkup(createElement(PaymentMethodsPanel, { methods, storeName: "Acme" }));
  assert.match(html, /aria-label="Add a Solana payout address for Solana Mainnet"/);
});

test("payment methods: everything active", () => {
  const page = text(renderToStaticMarkup(createElement(PaymentMethodsPanel, { methods: [m({}), m({ currency: "USDT" })], storeName: "Acme" })));
  assert.match(page, /2 of 2 active/);
  assert.doesNotMatch(page, /Add .* address/);
});

test("payment methods: a coin paused on its own, and coins paused by the fee balance", () => {
  const page = text(
    renderToStaticMarkup(
      createElement(PaymentMethodsPanel, {
        methods: [
          m({}),
          m({ currency: "EURC", status: "coin_paused" }),
          m({ network: "tron", network_name: "TRON Mainnet", currency: "USDT", token_standard: "TRC-20", fee: "fee_balance", status: "fee_balance_due", address_kind: "tron" }),
          m({ network: "tron", network_name: "TRON Mainnet", currency: "TRX", token_standard: "Native TRX", fee: "fee_balance", status: "fee_balance_due", address_kind: "tron" }),
        ],
        storeName: "Acme",
      })
    )
  );
  assert.match(page, /1 of 4 active/);
  assert.match(page, /EURC ERC-20 on-chain fee 0\.5% Coin paused by the platform/, "the coin says why, the network stays Active");
  assert.match(page, /TRON Mainnet Paused until the fee balance is paid/);
  assert.match(page, /the fee balance has reached your limit of \$5\.00\. They turn back on as soon as the balance is paid\./);
});

test("payment methods: the account's own limit is named, and who set it", () => {
  const due = [
    m({}),
    m({ network: "tron", network_name: "TRON Mainnet", currency: "USDT", token_standard: "TRC-20", fee: "fee_balance", status: "fee_balance_due", address_kind: "tron" }),
  ];
  const custom = text(
    renderToStaticMarkup(
      createElement(PaymentMethodsPanel, {
        methods: due,
        storeName: "Acme",
        feeBalanceLimit: { limitUsd: 25, source: "custom" },
      })
    )
  );
  assert.match(
    custom,
    /the fee balance has reached your limit of \$25\.00, set by Payvify for your account\. They turn back on as soon as the balance is paid\./
  );
  assert.match(custom, /When it reaches your limit of \$25\.00, set by Payvify for your account, those coins pause until it is paid\./);
  assert.doesNotMatch(custom, /\$5\.00/, "never the default when the account has its own");

  // The platform-wide limit, whatever the operator set it to, is not called the account's own.
  const platform = text(
    renderToStaticMarkup(
      createElement(PaymentMethodsPanel, {
        methods: due,
        storeName: "Acme",
        feeBalanceLimit: { limitUsd: 10, source: "default" },
      })
    )
  );
  assert.match(platform, /the fee balance has reached your limit of \$10\.00\. They turn back on/);
  assert.match(platform, /When it reaches your limit of \$10\.00, those coins pause/);
  assert.doesNotMatch(platform, /set by Payvify/);
  assert.equal(EMOJI.test(custom + platform), false);
});

const feeData = (o: Partial<FeeBalanceResponse>): FeeBalanceResponse => ({
  balance_usd: 2.1,
  limit_usd: 5,
  limit_source: "default",
  blocked: false,
  payable: true,
  min_payment_usd: 1,
  fee_percent: 0.5,
  payment_options: [{ network: "base", network_name: "Base Mainnet", currencies: ["USDC", "USDT"] }],
  payment_networks: ["base"],
  payment_currencies: ["USDC", "USDT"],
  fee_on_chain: { bitcoin: false, solana: true },
  entries: [],
  ...o,
});

test("fee balance notice: the balance, the account's limit and who set it", () => {
  const render = (data: FeeBalanceResponse) => renderToStaticMarkup(createElement(FeeBalanceNotice, { initialData: data }));

  const under = text(render(feeData({})));
  assert.match(under, /Fee balance: \$2\.10 Your limit: \$5\.00 /);
  assert.match(under, /When the balance reaches your limit of \$5\.00, these payment methods pause until you pay it:/);
  assert.doesNotMatch(under, /set by Payvify/);

  const custom = text(render(feeData({ balance_usd: 30, limit_usd: 25, limit_source: "custom", blocked: true })));
  assert.match(custom, /Some payment methods are paused until you pay your fee balance/);
  assert.match(custom, /Fee balance: \$30\.00 Your limit: \$25\.00\s?, set by Payvify for your account/);
  assert.match(custom, /Your balance has reached your limit\./);
  assert.match(custom, /Pay \$30\.00 now/);
  assert.doesNotMatch(custom, /\$5\.00/, "never the default when the account has its own");

  const customUnder = text(render(feeData({ balance_usd: 12, limit_usd: 25, limit_source: "custom" })));
  assert.match(customUnder, /Your limit: \$25\.00\s?, set by Payvify for your account/);
  assert.match(customUnder, /When the balance reaches your limit of \$25\.00, these payment methods pause/);

  const nothingOwed = text(
    render(feeData({ balance_usd: 0, entries: [{ id: "fl_1", kind: "payment", amount_usd: -5, invoice_id: null, network: "base", note: null, created_at: "2026-11-30T10:00:00.000Z" }] }))
  );
  assert.match(nothingOwed, /Fee balance: \$0\.00 Your limit: \$5\.00 Nothing is owed\./);
  assert.match(nothingOwed, /when the balance reaches your limit of \$5\.00, those payment methods pause until it is paid\./);

  // A response from before limit_source existed reads as the platform's limit.
  assert.doesNotMatch(text(render(feeData({ limit_source: undefined }))), /set by Payvify/);
  // An account that never owed anything sees no notice.
  assert.equal(render(feeData({ balance_usd: 0, entries: [] })), "");

  const html = render(feeData({ limit_source: "custom", limit_usd: 25 }));
  assert.match(html, /data-tour="fee-balance-limit"/);
  assert.equal(EMOJI.test(under + custom + nothingOwed), false);
});

test("payment methods: limits are shown only where a coin has its own", () => {
  const page = text(
    renderToStaticMarkup(
      createElement(PaymentMethodsPanel, {
        methods: [
          m({}),
          m({ network: "bitcoin", network_name: "Bitcoin Mainnet", currency: "BTC", token_standard: "Native BTC", fee: "fee_balance", address_kind: "bitcoin", min_usd: 10, max_usd: 50_000, custom_limits: true }),
        ],
        storeName: "Acme",
      })
    )
  );
  assert.match(page, /BTC Native BTC fee balance 0\.5% \$10\.00 to \$50,000\.00/);
  assert.doesNotMatch(page, /\$0\.50 to/, "the platform-wide limits are not repeated on every coin");
});

test("payment methods: the fee text follows the actual rate and limits, never a fixed 0.5% or $5", () => {
  const page = text(
    renderToStaticMarkup(
      createElement(PaymentMethodsPanel, {
        methods: [m({ fee_percent: 0.25 }), m({ currency: "ETH", token_standard: "Native ETH", fee: "fee_balance", fee_percent: 0.25 })],
        storeName: "Acme",
      })
    )
  );
  assert.match(page, /On-chain fee: the 0\.25% is split off inside the customer's payment\./);
  assert.match(page, /the 0\.25% is added to your balance, which you pay from this dashboard \(from \$1\.00\)\. When it reaches your limit of \$5\.00, those coins pause until it is paid\./);
  assert.doesNotMatch(page, /0\.5%/);

  const free = text(
    renderToStaticMarkup(
      createElement(PaymentMethodsPanel, { methods: [m({ fee: "none", fee_percent: 0 })], storeName: "Acme" })
    )
  );
  assert.match(free, /USDC ERC-20 no fee/);
  assert.match(free, /No platform fee is charged on these coins at the moment\./);
});

test("status: the most fundamental reason wins", () => {
  const base = { networkEnabled: true, coinEnabled: true, hasAddress: true, feeBalanceBlocked: false, pausedByFeeBalance: true };
  assert.equal(resolvePaymentMethodStatus(base), "active");
  assert.equal(resolvePaymentMethodStatus({ ...base, feeBalanceBlocked: true }), "fee_balance_due");
  assert.equal(resolvePaymentMethodStatus({ ...base, feeBalanceBlocked: true, pausedByFeeBalance: false }), "active");
  assert.equal(resolvePaymentMethodStatus({ ...base, hasAddress: false, feeBalanceBlocked: true }), "needs_address");
  assert.equal(resolvePaymentMethodStatus({ ...base, coinEnabled: false, hasAddress: false }), "coin_paused");
  assert.equal(resolvePaymentMethodStatus({ ...base, networkEnabled: false, coinEnabled: false }), "paused");
});

test("status: the fee balance pauses exactly the coins the invoice gate pauses", () => {
  // Whatever the gate's rule (fee-ledger.ts), the panel follows it.
  const families = { base: "evm", solana: "solana", bitcoin: "bitcoin", litecoin: "bitcoin", dogecoin: "bitcoin", tron: "tron" } as const;
  for (const network of Object.keys(families) as Array<keyof typeof families>) {
    for (const fee of ["on_chain", "fee_balance"] as const) {
      assert.equal(
        isMethodPausedByFeeBalance(network, fee),
        isFeeUncollectableRail({
          network,
          family: families[network],
          resolvedMode: fee === "on_chain" ? "router_split" : "direct_p2p",
        }),
        `${network} with ${fee}`
      );
    }
    assert.equal(isMethodPausedByFeeBalance(network, "none"), false, `${network}: nothing is owed without a fee`);
  }
  assert.equal(isMethodPausedByFeeBalance("litecoin", "fee_balance"), true);
  assert.equal(isMethodPausedByFeeBalance("tron", "fee_balance"), true);
  assert.equal(isMethodPausedByFeeBalance("base", "fee_balance"), true, "a direct EVM transfer");
  assert.equal(isMethodPausedByFeeBalance("base", "on_chain"), false, "the router takes the fee");
  assert.equal(isMethodPausedByFeeBalance("bitcoin", "on_chain"), true, "Bitcoin's fee output is not enforced");
});

test("Bitcoin is a fee-balance coin even in split-output mode, and pauses at the limit", async () => {
  const { buildResolvedConfig } = await import("../src/lib/runtime-config");
  const treasury = "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa";
  const saved = globalThis.__payvifyRuntimeConfigCache;
  globalThis.__payvifyRuntimeConfigCache = {
    expiresAt: Date.now() + 60_000,
    data: buildResolvedConfig(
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
      { btc_fee_mode: "atomic_multi_output", treasury_bitcoin_address: treasury }
    ),
  };
  try {
    const store = {
      wallet_base: "",
      wallet_polygon: "",
      wallet_arbitrum: "",
      wallet_bsc: "",
      solana_payout_address: "",
      bitcoin_payout_address: "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",
      litecoin_payout_address: "",
      dogecoin_payout_address: "",
      tron_payout_address: "",
      default_settlement_mode: "auto",
      allow_direct_settlement: 0,
    } as Parameters<typeof describeStorePaymentMethods>[0];
    const bitcoinOf = (methods: PaymentMethod[]) => methods.find((x) => x.network === "bitcoin")!;
    // A QR code or exchange payment carries no fee output: the fee goes on the balance.
    assert.equal(bitcoinOf(await describeStorePaymentMethods(store)).fee, "fee_balance");
    assert.equal(bitcoinOf(await describeStorePaymentMethods(store)).status, "active");
    assert.equal(bitcoinOf(await describeStorePaymentMethods(store, { feeBalanceBlocked: true })).status, "fee_balance_due");
    // The platform's own Bitcoin address owes nothing and is never paused.
    const own = bitcoinOf(await describeStorePaymentMethods({ ...store, bitcoin_payout_address: treasury }, { feeBalanceBlocked: true }));
    assert.equal(own.fee, "none");
    assert.equal(own.status, "active");
  } finally {
    globalThis.__payvifyRuntimeConfigCache = saved;
  }
});
