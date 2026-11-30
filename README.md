# Payvify

Non-custodial crypto payment gateway. Merchants create invoices, payers pay from their own wallet straight to the merchant's wallet, and Payvify verifies the payment on-chain and notifies the merchant with a signed webhook. Payvify never holds funds.

Supported: USDC, USDT, EURC and ETH on Base; USDC, USDT and POL on Polygon; USDC, USDT and ETH on Arbitrum One; USDC, USDT and BNB on BNB Smart Chain; USDC, USDT, EURC and SOL on Solana; BTC on Bitcoin, LTC on Litecoin and DOGE on Dogecoin; USDT and TRX on TRON. These 22 network and coin pairs are `MAINNET_RAILS` in `src/lib/rail-controls.ts`; the operator can switch any network or coin off in Admin, Networks & Coins. Base Sepolia is available as a sandbox when explicitly enabled.

## Stack

- Next.js 15 (App Router) and React 19, deployed on Vercel
- PostgreSQL through `pg` (Supabase transaction pooler in production)
- `viem` for EVM, JSON-RPC for Solana, Esplora for Bitcoin
- `PayvifyRouter.sol` (Solidity 0.8.20, OpenZeppelin) built with Hardhat

## Layout

| Path | What lives there |
|---|---|
| `src/app` | Pages and API routes |
| `src/app/api/v1/invoices` | Public merchant API: create an invoice, read its status |
| `src/app/api/verify-payment` | Explicit verification of a submitted transaction |
| `src/app/api/admin` | Admin API, every route guarded by `verifySuperAdminRequest` |
| `src/app/api/cron/maintenance` | Expiry, payment sweep, webhook retries |
| `src/lib` | Domain logic (see below) |
| `src/components` | Client components |
| `contracts/PayvifyRouter.sol` | The on-chain payment splitter |
| `tests` | Unit tests (`npm test`) |

Modules worth knowing before changing payment code:

- `evm-payment-logs.ts`, `solana-binding.ts`, `payment-recency.ts`: the rules that decide whether a transaction pays an invoice. Pure and unit-tested.
- `chains.ts`, `solana-verifier.ts`, `bitcoin-verifier.ts`: fetch chain data and apply those rules.
- `invoice-verification.ts`: "check this invoice now", shared by polling, `submit_tx` and the cron sweep.
- `invoice-settlement.ts`: the only place an invoice becomes `confirming` or `paid`. One transaction settles one invoice.
- `admin-access.ts`, `admin-guard.ts`: the single rule for Super Admin access, used by admin routes and by every admin page.
- `safe-outbound.ts`: webhook delivery to merchant URLs (public hosts only, no redirects).

## Environment

Copy `.env.example` to `.env.local` and fill it in. Never commit real values.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `DATABASE_CA_CERT` | Optional. PEM of the database provider's CA. When set, the server certificate and host name are verified |
| `NEXT_PUBLIC_APP_URL` | Canonical origin, used for payment links, sitemap and metadata |
| `NEXT_PUBLIC_ENABLE_TESTNET` | `true` enables the Base Sepolia sandbox. Anything else, or unset, disables it |
| `MASTER_ENCRYPTION_KEY` | 64 hex characters. Encrypts stored API keys, webhook secrets and RPC URLs |
| `JWT_SECRET` | Signs session cookies |
| `ADMIN_MASTER_PIN` | Second unlock for the admin area. Choose your own; there is no default |
| `CRON_SECRET` | Required in production for the maintenance cron to run |
| `RPC_*`, `*_RPC_URL`, `BITCOIN_API_URL` | Optional fallback endpoints. Primary endpoints are managed in Admin, encrypted in the database |

In production the app refuses to start without `MASTER_ENCRYPTION_KEY`, `JWT_SECRET` and `ADMIN_MASTER_PIN`.

`DEPLOYER_PRIVATE_KEY` is read only by Hardhat when deploying the contract. It must never be set in Vercel. The wallet it belongs to owns the router contracts and can change their fee and treasury, so keep it in a hardware wallet or a multisig rather than in a file.

## Running locally

```powershell
npm install
npm run dev
```

**Use a development database.** On its first query the app creates its tables, applies schema migrations and seeds starter content, and normal use writes to the database (invoice expiry, rate limits, logs). Do not point `DATABASE_URL` in `.env.local` at the production database.

### First admin account

1. Register at `/register`. Save the Personal Access Key shown once; it is required at every login together with the username and password.
2. Promote the account: `npm run admin:promote -- <username>`.
3. Sign in at `/login`, open `/admin`, enter `ADMIN_MASTER_PIN`, and enrol an authenticator app under Security. Store the recovery codes.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server on port 3000 |
| `npm run build` | Production build |
| `npm run typecheck` | TypeScript check |
| `npm test` | Unit tests (Node test runner through `tsx`) |
| `npm run db:seed` | Force a full re-seed of starter content |
| `npm run admin:promote -- <username>` | Give an account the `super_admin` role |
| `npm run aml:seed-ofac` | Load the sanctions screening list |
| `npm run compile:contracts` | Compile `PayvifyRouter.sol` |
| `npm run test:contracts` | Run the contract tests on Hardhat's in-memory network |
| `npm run check:sql` | Check every static SQL statement in `src` against the schema of the database in `DATABASE_URL` (statements are prepared, never executed) |
| `FORK_URL=<rpc> FORK_NET=base npx hardhat run scripts/fork-check-router.ts` | Exercise the router against the real USDC/USDT contracts on a local copy of a chain (no funds needed); add `ROUTER_ADDRESS` to test a deployed contract |
| `npm run deploy:<network>` | Deploy the router (`base`, `polygon`, `arbitrum`, `bsc`, `base-sepolia`) |

## How a payment is recognised

1. An invoice is created with a fixed amount, network and merchant wallet. On EVM it settles either through the router contract (`router_split`, fee taken on-chain) or as a direct transfer (`direct_p2p`, no fee, with a small unique amount offset so the transfer can be told apart).
2. The payer pays from the checkout page with a browser wallet, by QR, or manually.
3. Verification runs when the checkout page polls, when a transaction is submitted, and from the maintenance cron. It checks the emitting contract, event, recipient, token and amount on EVM; balance changes plus the invoice's reference key or memo on Solana; outputs on Bitcoin.
4. A matched transaction is recorded once (`invoices.tx_hash` is unique among paid invoices) and the merchant's webhook is sent, signed with HMAC-SHA256 in `X-Payvify-Signature`.

An invoice that was paid shortly after its window closed can still be settled for 26 hours, but only by a transaction submitted for that invoice or carrying its Solana reference key.

## Fees

The fee on EVM is charged by each router contract at the rate stored in the contract, and invoices there are priced with that rate. The fee setting in Admin applies to Solana and Bitcoin. Admin, Wallets, On-Chain Inspection shows what every contract charges and flags any difference.

## Deployment

Pushing to `main` deploys to production on Vercel. Schema migrations in `src/lib/db.ts` (`MARKED_SCHEMA_MIGRATIONS`) are applied on the first request after a deploy.

The maintenance cron is defined in `vercel.json`. How quickly an unattended payment is noticed, and how quickly a failed webhook is retried, is the cron interval. Vercel's Hobby plan allows one run per day; a paid plan allows a schedule of minutes.

## End-to-end checks

These run the application's real code against real chains without spending anything. They need `DATABASE_URL` and work inside one database transaction that is always rolled back, so nothing they create is kept.

| Command | What it proves |
| --- | --- |
| `FORK_URL=<base rpc> npm run e2e:fork` | Starts a local copy of Base on port 8545; leave it running for the next two |
| `npm run e2e:evm` | A payment encoded with the checkout's ABI goes through the deployed router, and the server's verifier finds it, accepts it once, and rejects it for any other invoice |
| `npm run e2e:flow` | Invoice, payment, settlement, fee owed on a real Bitcoin transaction and a hand-sent Solana transfer, refusal at the platform fee balance limit in force, paying the balance, Bitcoin available again |
| `npm run e2e:solana` | The Solana Pay endpoint returns a transaction with both transfers for USDC, USDT and SOL, and Solana mainnet accepts each in simulation |
| `npm run e2e:scan` | A real transfer made about 650 blocks ago is found by the verifier on Base, Polygon, Arbitrum and BSC, using only the configured RPC providers |
| `npm run check:chains` | Token addresses, decimals and chain ids match the chains, and the public endpoints the checkout gives to a payer's browser answer with CORS |

## How the platform fee is collected

The fee is taken on-chain wherever the chain allows it, and recorded as owed where it does not.

| Rail | What happens to the fee |
| --- | --- |
| USDC / USDT on Base, Polygon, Arbitrum, BSC | The router contract sends the merchant share and the fee in the payer's own transaction. A store cannot opt out; only the operator can allow direct transfers for a store (Admin, Wallets). |
| USDC / USDT / SOL on Solana | The payment carries two transfers. The checkout QR is a Solana Pay transaction request (`/api/solana-pay/<invoice>`), so a phone wallet gets both transfers too. A payment sent by hand to the merchant is still accepted, without the fee. |
| Bitcoin | A wallet cannot split a payment, so the merchant receives everything. |

Whenever a payment settles without its fee, the fee is written to `fee_ledger` by the same statement that marks the invoice paid. The balance is per account (all of a user's stores). When it reaches the account's limit, new invoices on rails that cannot take the fee are refused with `FEE_BALANCE_DUE`; router and Solana invoices keep working. The limit is the account's own when the operator set one on its profile (Admin, Merchants), otherwise the platform default set in Admin, Kill-Switches & Fees, which is $5 (`FEE_BALANCE_LIMIT_USD` in `src/lib/fee-ledger.ts`) until a value is saved. Public pages, docs, guides and the llms files quote the platform default through the `{{fee_limit}}` token (see "Settings in public text" below), so a change in Admin shows there without a deploy. The merchant pays the balance from the dashboard with an invoice that settles straight into the treasury, and the credit is written when that payment is confirmed on-chain. The operator sees every balance in Admin, Wallets and can forgive one with a recorded reason.

A store whose payout wallet is the treasury itself owes nothing, and nothing accrues while the fee is set to zero.

## Settings in public text

Text that states a value the operator sets in the super admin quotes it through a settings token, never as a number, so a change in Admin shows everywhere without a deploy:

| Token | Value | Default |
| --- | --- | --- |
| `{{fee_percent}}`, `{{net_percent}}` | The platform fee, and what the merchant receives | 0.5%, 99.5% |
| `{{fee_limit}}`, `{{fee_limit_sales}}` | The platform fee balance limit, and the sales whose fee reaches it | $5, $1,000 |
| `{{wl_surcharge}}`, `{{wl_free_threshold}}` | The white-label surcharge, and the settled volume after which white-label is free | 0.5%, $20,000 |
| `{{invoice_expiry}}` | The invoice window | 30 minutes |
| `{{min_invoice}}`, `{{max_invoice}}` | The smallest and largest invoice | $0.50, $1,000,000 |
| `{{affiliate_share}}`, `{{affiliate_min_payout}}` | The affiliate share of the platform fee, and the minimum payout | 20%, $10 |
| `{{network_count}}`, `{{coin_count}}`, `{{rail_count}}` | The networks, coins and network and coin pairs switched on | 9, 11, 22 |
| `{{network_list}}`, `{{coin_list}}` | The networks and coins switched on, listed by name | all of them |
| `{{confirmations:bitcoin}}`, `{{blocks:bitcoin}}` | The confirmations a network waits for (any network key after the colon) | per network |
| `{{wait:litecoin}}` | How long those confirmations take at the network's average block time | 5 minutes on Litecoin |

The grammar, the arithmetic tokens (`{{fee_of:1000}}` is the fee on $1,000; `{{fee_units:min}}` the fee on the smallest invoice; `{{invoice_expiry:+2}}` the window plus two minutes; `{{wl_total_of:5000}}` and `{{wl_months:5000}}` for white-label examples, and others) and the formatting flags (`dp2`, `dc`, `sp`, `adj`, `word`, `cents` for "half a cent", `a` for "a" or "an" before a value, and others) are documented at the top of `src/lib/settings-text.ts`.

- Server code reads the values with `getSettingsTextValues()` (`src/lib/settings-text-server.ts`: cached for 15 seconds, cleared when a setting is saved, never throws) and replaces the tokens with `applySettingsText` or `applySettingsTextDeep` before anything is rendered, so no visitor, crawler or email ever sees a raw token.
- Client components use `useSettingsText()` or `<SettingsText text="..." />` from `src/components/SettingsTextProvider.tsx`; the root layout provides the values.
- Blog posts and guides stored in the database use the same tokens. The blog editor and the ad slot editor in Admin list them.
- `npx tsx scripts/settings-text-codemod.ts <files>` lists literal values that could become tokens (`--write` applies them), and `npx tsx scripts/settings-text-invariant.ts <files>` checks that a converted file, rendered at the defaults, reads exactly as its committed version.

A change shows on the next request of the server that saved it and within 15 seconds on the others. The store plugins run on the merchant's own server and cannot follow these settings, so what merchants read about them (`readme.txt` and the changelogs) names no fee, limit or count.

## EURC and euro amounts

EURC (Circle's euro stablecoin) is accepted on Base and Solana, the two served networks where Circle issues it. The token addresses in `src/lib/chain-constants.ts` are the ones in Circle's developer documentation; `npm run check:chains` compares them with the chains.

An invoice amount is in US dollars unless `amount_currency` is `EUR`. A euro amount paid in EURC is charged exactly (250 EUR is 250.00 EURC). Every other mix (dollars paid in EURC, euros paid in USDC or BTC) is converted once, when the invoice is created, at a live EUR/USD rate from foreign-exchange sources; without a rate no such invoice is created. `base_amount` always holds the dollar value, which limits, fees and reports use.

On Base the router only moves tokens on its whitelist. Until EURC is listed (`scripts/whitelist-token.ts`, an owner transaction), a EURC invoice there is created as a direct transfer and its fee is recorded as owed; once listed, it goes through the router like USDC. The application reads the whitelist from the contract, so nothing needs redeploying after the listing.

`npm run e2e:eurc` covers both networks.

## Smart contract

`PayvifyRouter.processPayment` pulls the invoiced tokens from the payer and sends the merchant share and the fee in one transaction. The fee is capped at 5% in the contract. The contract has not been audited by a third party.

The source in this repository is version 2. It differs from the first deployment in four ways, and keeps `processPayment` and the `PaymentRouted` event unchanged:

- A payment is identified by the invoice id together with the merchant, token and amount. In version 1 the invoice id alone was the key, so anyone could call the contract with someone else's invoice id and a dust amount and make the real payment revert.
- `rescueTokens` lets the owner return tokens that were sent to the contract by mistake. Version 1 had no way to move them. No payment leaves a balance in the contract, so this is not a way to hold customer funds.
- Ownership moves in two steps (`transferOwnership`, then `acceptOwnership` from the new wallet).
- The contract cannot be named as the merchant.

The contract is not upgradeable: moving to version 2 means deploying a new contract on each network and entering its address in Admin, Wallets. Each invoice stores the router it was created with, so invoices opened before the switch are still verified against the old contract. Admin, Wallets shows the version of the contract behind each address.

To see what a deployment would cost without sending anything, set `DRY_RUN=1` (PowerShell: `$env:DRY_RUN=1; npm run deploy:base`). It prints the gas estimate, the current cost and the deployer's balance, and stops.

After deploying, enter the contract address for that network in Admin, Wallets. Until an address is set, invoices on that network use `direct_p2p`.
