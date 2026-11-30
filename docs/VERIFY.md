# Verifying Payvify: `npm run verify`

`npm run verify` checks that what Payvify offers works, and writes the result
to `verify-report.md` in the project root (or to the path given with
`--report`). It runs suites, each in its own child process with a hard time
limit. A check ends PASS, FAIL or SKIP (with the reason).

The run as a whole ends with one of these results and exit codes:

| Result | Exit code | When |
|---|---|---|
| PASS | 0 | Every requested suite ended cleanly, recorded at least one PASS and no FAIL. |
| FAIL | 1 | A check failed, or a suite crashed or reached its time limit. |
| INCOMPLETE | 3 | Nothing failed, but a requested suite recorded no PASS at all: every check was skipped (for example the database suite was not allowed to start), so it proved nothing. The headline names the suite and why. |
| INTERRUPTED | 130 (Ctrl+C) or 143 (SIGTERM) | The run was stopped by a signal. |

Exit code 2 means the command line was not understood.

Ctrl+C (or SIGTERM) stops the running suite (it gets the signal and 4 seconds
to end its database transaction on the server, then its whole process tree is
killed), starts no further suite, and still writes the report of what
finished: the check that was running is reported as FAIL ("interrupted"), and
the suites that never started are listed as "not run (interrupted)". A second
Ctrl+C kills the tree and exits at once, without a report.

```bash
npm run verify                                   # static suite (the default)
npm run verify -- --external                     # public chain, RPC and price APIs (read-only)
PAYVIFY_VERIFY_ALLOW_PROD=1 npm run verify -- --db   # database suite (see the safety section)
npm run verify -- --http --base https://payvify.io   # requests to the live site
npm run verify -- --all                          # every suite, plus the contract tests
```

On Windows PowerShell set the variable first: `$env:PAYVIFY_VERIFY_ALLOW_PROD = "1"`.

| Option | Meaning |
|---|---|
| `--static`, `--db`, `--external`, `--http` | Run these suites (several may be given). With none, `--static` runs. |
| `--all` | All four suites, and `--contracts`. |
| `--report <path>` | Where to write the Markdown report. Default `verify-report.md`. |
| `--json <path>` | Also write every check as JSON. |
| `--base <url>` | Site for the HTTP suite. Default `https://payvify.io`. A preview URL works too. |
| `--contracts` | Run the Hardhat contract tests in the static suite. |
| `--max-pages <n>` | Crawl at most `n` sitemap URLs in the HTTP suite. |

Time limits per suite: static 35 min, database 9 min, external 6 min, HTTP 25
min. When a limit is reached the suite's process tree is killed; the checks
that finished are still in the report, and the check that was running is
reported as FAIL.

## The report

`verify-report.md` starts with the overall result and counts (and, for
INCOMPLETE or INTERRUPTED, the reason), the command, the commit (and whether
the working tree had uncommitted changes) and a table per suite. Failed checks
follow with their full details, then the skipped checks with the reason, then
every check in a table: result, id, area, what it proves, time, first line of
details. A suite whose checks were all skipped shows as "INCOMPLETE (all
skipped)", never as passed.

Details never contain secrets: the values of sensitive environment variables
(keys, tokens, passwords, database and RPC URLs, the master PIN), API keys
(`pvf_live_...`), webhook secrets (`whsec_...`), session tokens and stored
ciphertext are removed, and an RPC provider URL is shown as its host only.
Add `verify-report.md` to `.gitignore` before committing.

## Static suite (default)

No database and no network. Safe to run any time.

| Check | What a PASS proves |
|---|---|
| `static.typecheck` | `tsc --noEmit` on `tsconfig.json` (the application under `src/`) has no error. |
| `static.typecheck-scripts` | `tsc` on `tsconfig.verify.json` (tests, scripts and `hardhat.config.ts`) has no error. Errors are listed per file. |
| `static.unit-tests` | Every test in `tests/**/*.test.ts` passes (`node --test`, pure, no database). Failing tests are listed by name. |
| `static.verifier-self-tests` | The verifier's own logic passes `scripts/verify/tests/*.test.ts`: the database safety guard and savepoint pool, the report, argument parsing, secret redaction, the page audit, the network guard, the coverage helpers. |
| `static.contracts` | With `--contracts`: `hardhat test` passes on Hardhat's in-memory network (`FORK_URL` is cleared for the run). |
| `static.plugins.build-check` | `node scripts/build-plugins.mjs --check`: the zips in `public/downloads`, `src/lib/integrations/plugin-manifest.ts` and `src/lib/woocommerce-plugin.ts` are exactly what the plugin sources build. Fix: `npm run build:plugins`. |
| `static.plugins.static-checks` | `scripts/check-plugins.mjs` without Docker: every PHP file starts with `<?php` and has its direct-access guard, all 22 network/coin pairs are offered, no emoji, no testnet wording. |
| `static.plugins.php-lint` | `php -l` on every plugin PHP file under PHP 8.3 and the plugin's minimum PHP, in Docker. SKIP when Docker is not reachable. |
| `static.route-guards.admin` | Every handler under `/api/admin` (except unlock) calls `verifySuperAdminRequest()` or `getUnlockedSuperAdmin()` before it reads the body or the database, and returns early when access is denied. |
| `static.route-guards.admin-unlock` | `/api/admin/unlock` checks the signed-in super admin itself, is rate limited and compares the master PIN in constant time. |
| `static.route-guards.merchant` | Every handler under `/api/merchant` and `/api/user` calls `getAuthenticatedUser()` or `getMerchantContext()` first and refuses when nobody is signed in. |
| `static.route-guards.cron` | Every cron handler starts with the shared `isAuthorizedCronRequest()` and answers `unauthorizedCronResponse()` otherwise. |
| `static.route-guards.cron-auth` | The shared cron check accepts only `Authorization: Bearer <CRON_SECRET>`, compared in constant time, and refuses everything in production when the secret is not set. |
| `static.route-guards.v1` | `POST /api/v1/invoices` requires a `pvf_live_` `X-Payvify-Key`, looks it up by SHA-256, answers 401 otherwise, refuses a suspended owner and is rate limited; the public invoice endpoints are rate limited before any database read. |
| `static.route-guards.public` | Every other API route is on the reviewed list of public routes (`PUBLIC_ROUTES` in `scripts/verify/lib/route-guards.ts`), and each of its handlers that changes something is rate limited. |
| `static.coverage.rails` | `MAINNET_RAILS` equals every network/coin pair of `chain-constants.ts` minus Base Sepolia, in order (22 today). |
| `static.coverage.assets` | Every rail has an asset address and decimals. |
| `static.coverage.customer-rails` | Universal checkout offers exactly those 22 pairs, never the testnet. |
| `static.coverage.request-schema` | The API schema accepts an invoice on every rail and refuses a coin on a network that does not carry it. |
| `static.coverage.network-pages` | Every network has a `/networks` page whose token list names each coin accepted on it. |
| `static.coverage.accept-pages` | Every accepted coin has an `/accept` page listing exactly the networks it is accepted on. |
| `static.coverage.check-plugins-rails` | The pair list in `scripts/check-plugins.mjs` equals `MAINNET_RAILS`. |
| `static.coverage.plugin-meta` | Every `plugins/*/plugin.json` has the fields the build and the checks need, in the right formats. |
| `static.coverage.plugin-rails` | Every plugin's PHP names all 22 pairs. |
| `static.coverage.woocommerce-module` | `src/lib/woocommerce-plugin.ts` exports exactly the WooCommerce plugin's main PHP file. |
| `static.coverage.plugin-manifest` | `PLUGIN_RELEASES` has one entry per plugin with its version and file name, and each zip has the size and SHA-256 the manifest states. |
| `static.coverage.integration-downloads` | Every integration page that offers a download points at a release in the manifest. |

The route-guard audit reads source text, so a route added later is checked the
moment it exists. It is an audit of what the code says, not a proof: a check
made through a helper in another file is reported as missing; move the check
into the handler or into a function of the same file.

## Database suite (`--db`, opt-in)

It runs the application's own code against the database in `.env.local`,
which is the production database, so it refuses to start unless
`PAYVIFY_VERIFY_ALLOW_PROD=1` is set and `NODE_ENV` is not `production`.

### Safety

Everything happens in one transaction on one connection, and it always ends
in ROLLBACK (`scripts/verify/db/harness.ts`):

1. It does not start while any application SQL names a table as
   `public.<table>`.
2. `BEGIN`, then `SET LOCAL statement_timeout = '30s'`, `lock_timeout = '2s'`,
   `idle_in_transaction_session_timeout = '120s'`, an `application_name`
   unique to the run (`payvify-verify-` and 8 random hex digits) and, where the
   server has it (PostgreSQL 17 and later), `transaction_timeout` of 8.5
   minutes, so the server itself ends the transaction whatever happens to
   this process. If the process dies or hangs, the server rolls the
   transaction back.
3. The lock watchdog (`scripts/verify/db/watchdog.ts`) starts on a second
   connection before the first lock on a live table is taken. Once a second,
   in a read-only transaction with a 5-second statement limit, it checks
   whether any other session waits for a lock this run holds
   (`pg_blocking_pids`: a schema change at a production cold start, an
   advisory lock, anything) and whether the run has been open 8 minutes. On
   either, or when it cannot check three times in a row, it ends the run's
   transaction on the server at once with `pg_terminate_backend`, naming the
   backend by its pid and by the run's unique `application_name` (so it can
   never end another session, even through a connection pooler), and the
   suite records `db.watchdog` as FAIL with the reason and stops. A waiting
   schema change therefore goes through within about a second.
4. It does not go on while any live table is locked exclusively or waits for
   such a lock (a schema change in progress): that is recorded as SKIP.
5. Every table of the live schema gets a temporary copy (`CREATE TEMP TABLE x
   (LIKE public.x INCLUDING ALL)`). A temporary table is private to the
   session and shadows the live one for every unqualified name, which is how
   the application names its tables. Schema changes `db.ts` has not applied in
   production yet (pending marked migrations) are replayed on the copies only,
   one statement at a time: only `CREATE TABLE` (run as `CREATE TEMP TABLE`),
   `ALTER TABLE`, `CREATE [UNIQUE] INDEX ... ON`, `INSERT`, `UPDATE` and
   `DELETE` are allowed, each naming one unqualified table, and before each
   statement that table is checked to be this session's temporary copy.
   `DROP`, `ALTER INDEX`, `REINDEX`, `CLUSTER`, triggers, policies, rules,
   functions, procedural blocks, renaming a table, quoted identifiers,
   schema-qualified names, sequences, row locks and anything not recognised
   are refused, and then nothing of that migration runs (a FAIL).
6. Only the rows of `system_settings` and `platform_settings` are copied in.
   The test user and store are built column by column (no real account is
   copied), with freshly generated payout addresses on all 9 networks.
7. Every name is checked to resolve to the session's temporary schema.
8. `SET LOCAL transaction_read_only = on`. From here any write to a live
   table, and any `SELECT ... FOR UPDATE` on one, fails at once; a probe write
   proves it (SQLSTATE 25006) before any application code runs.
9. The application uses a wrapped pool (`scripts/verify/db/pg-wrapper.ts`):
   every statement runs in its own savepoint, the exact `BEGIN`, `COMMIT` and
   `ROLLBACK` of `withRawTransaction` become savepoints, and any other
   transaction control (`COMMIT AND CHAIN`, `END`, `SET TRANSACTION`,
   `SET transaction_read_only`, `DISCARD`, DDL, ...) is refused before it
   reaches the server. A `CREATE TABLE IF NOT EXISTS` on a table that exists
   (it has a temporary copy) is answered by the pool as the no-op it is.
10. Network: `fetch` is denied by default. Telegram, Resend and the AML oracle
   are answered locally; only read-only public chain and price APIs are
   allowed, and anything that would broadcast a transaction is refused.
   `node:http`/`https` may only reach this machine. Merchant webhooks go to a
   receiver on 127.0.0.1. Every network's RPC pool is pinned to public
   endpoints with no database id, so `rpc_endpoints` is never written.
11. At the end: deferred work is drained, the watchdog stops, the session's
   locks on live tables are listed (only AccessShareLock is acceptable),
   ROLLBACK, the pool is replaced by one that refuses every query, and a
   separate read-only transaction (with statement, lock and idle limits)
   confirms that none of the run's rows exist in the live tables and no
   temporary table is left.
12. Ctrl+C, SIGTERM or a crash ends the transaction on the server through the
   watchdog's connection (this works even while a statement is running),
   closes the connection and exits; a second signal exits at once.

Do not deploy while the suite runs when it reports pending migrations: a cold
start of the new code runs those schema changes on the live tables, which
would wait for the run's read locks. The watchdog then ends the run within
about a second (a FAIL); run it again after the deployment.

When the harness does not open, the suite records `db.harness` as SKIP only
when the run was not meant to happen now (`PAYVIFY_VERIFY_ALLOW_PROD` not set,
`NODE_ENV=production`, no `DATABASE_URL`, a schema change in progress). Every
other refusal is a FAIL, because it points at a defect: a pending migration
that does not apply or would touch a live object, names that do not resolve to
the copies, a transaction that did not become read-only, a probe write that
was not refused, unreadable migrations, schema-qualified SQL, a watchdog that
could not start. A suite whose only check is a SKIP makes the run INCOMPLETE,
never PASS.

`npx tsx scripts/verify/probe-db.ts` (with the same variable) runs only the
set-up and these checks, with no payment code and no network request, under
the same watchdog with a 2-minute limit. It prints NOT RUN for a precondition
and FAIL for anything else.

### Checks

| Check | What a PASS proves |
|---|---|
| `db.harness` | The transaction above opened: every live table shadowed, pending migrations replayed on the copies only, live writes refused (25006), limits set. |
| `db.watchdog` | No other database session waited for a lock the run held, and the run stayed within its 8-minute limit (checked every second from a second connection). On a FAIL the watchdog had already ended the transaction on the server. |
| `db.config` | The runtime configuration loads. Lists the live fee, networks, paused coins, per-coin limits and maintenance state. For the run, the copies have every network and coin on, no limits and checkout open; if the live fee is 0 the copy uses 0.5% so fee accrual can be checked. |
| `db.fixtures` | The test user and store (payout address on all 9 networks, webhook to the local receiver) can be written, and the generated addresses pass the application's validators. |
| `db.rail.<network>.<coin>` (22) | An invoice on that rail is created with the right asset, payout address, amount and units, expiry, settlement mode (Litecoin, Dogecoin, TRON and native ETH/POL/BNB are always direct; USDC/USDT go through the router when one is configured), fee fields, unique amount for direct transfers, block number on EVM, and a create response with the hosted payment URL. EVM rails SKIP when no public RPC answers; price-quoted coins SKIP when no price can be read. |
| `db.customer-choice` | An invoice without network and coin offers exactly the enabled rails, never the testnet, and stores network and coin as empty. |
| `db.customer-choice.api` | Through the public invoice API the choice shows as not selected, a choice is stored and priced, and can be undone before payment. |
| `db.settle.direct` | Settling a direct-rail invoice marks it paid and records one fee accrual of base amount x fee%. |
| `db.settle.router` | Settling a router-rail invoice records nothing on the fee balance. |
| `db.settle.once` | Settling again changes nothing; the same transaction cannot pay a second invoice. |
| `db.webhook.delivery` | Each settlement sends one `invoice.paid` webhook: `X-Payvify-Signature` is HMAC-SHA256 of the raw body with the store's secret (recomputed independently), `X-Payvify-Event` and `X-Payvify-Delivery` match the body and the log row, every documented field is present in order, and the delivery is logged as successful. |
| `db.webhook.retry` | A failed delivery is logged with the next attempt number and a new delivery id; a later resend succeeds; the documented total of 5 attempts holds. |
| `db.webhook.fee-settlement` | A fee-balance payment credits the balance and is never sent to the store's webhook. |
| `db.fee-balance.limit` | At the account's fee balance limit (its own, else the platform limit set in the super admin, $5 by default) a direct rail is refused with `FEE_BALANCE_DUE` (also through the API), a router rail still works, and paying the balance re-opens it. |
| `db.rails.coin-paused` | A paused coin is refused with `COIN_PAUSED` (503 through the API) and is not offered to customers. |
| `db.rails.limits` | A per-coin minimum and maximum refuse amounts outside them with their codes (400 through the API) and accept amounts inside. |
| `db.idempotent.create` | The same order (amount, coin, network, or the same customer-choice limits) returns the open invoice; a new amount makes a new one. |
| `db.idempotent.api` | `POST /api/v1/invoices` answers 201, then 200 with the same invoice for the same request. |
| `db.api.auth` | 401 without a key, with a malformed key and with an unknown key (logged), 403 for a suspended owner. |
| `db.api.validation` | 400 for invalid JSON, a string amount, a coin its network does not carry, and the testnet. |
| `db.api.rate-limit` | 429 with `Retry-After` past 120 requests a minute. |
| `db.cleanup` | Only AccessShareLock was taken on live tables, the transaction rolled back, and no run row or temporary table remains. |
| `db.network` | Nothing left the machine except read-only chain and price requests; no broadcast was attempted. |

## External suite (`--external`)

Read-only requests to keyless public APIs; no database, no secrets.

| Check | What a PASS proves |
|---|---|
| `external.checkout-rpc.<base, polygon, arbitrum, bsc>` | At least one public RPC endpoint handed to wallets answers the right chain id with CORS for payvify.io, and the first one does. |
| `external.tokens.<network>` | USDC, USDT and EURC contracts report the decimals and symbol `chain-constants.ts` assumes. |
| `external.tokens.solana` | The USDC, USDT and EURC mints report the assumed decimals. |
| `external.tron.usdt` | USDT on TRON reports 6 decimals through TRON's JSON-RPC and through TronGrid. |
| `external.server-rpc.<network>` | Every public fallback endpoint of `rpc-manager.ts` (all 9 networks: EVM, Solana, Bitcoin and Litecoin Esplora, the Dogecoin API, TRON) answers with the chain tip, and their tips agree within about two minutes of blocks. An endpoint that does not answer is asked once more after 2 seconds; if it stays silent the check fails and names it, because the server would have one fallback fewer on that network. |
| `external.price.<coin>` | For BTC, SOL, ETH, POL, BNB, LTC, DOGE and TRX at least one source `price-feed.ts` asks answers, and the sources agree within 5%. |
| `external.price.EUR` | EUR/USD from Coinbase, Kraken or the ECB, agreeing within 2%. |
| `external.fiat-display-rates` | The checkout's local-currency display rates load for every display currency. |

## HTTP suite (`--http`, opt-in)

Requests to the site at `--base`. They write a few rate-limit and
security-log rows on that site (one request per API handler), so it is not
run on a schedule.

| Check | What a PASS proves |
|---|---|
| `http.reachable` | The site answers. |
| `http.robots` | robots.txt names the sitemap and disallows `/admin`, `/dashboard` and `/api/`. |
| `http.llms`, `http.llms-full` | Both answer 200 with plain text. |
| `http.sitemap` | sitemap.xml lists the site's pages on one origin: `https://payvify.io`, or the preview given with `--base`. A URL on `http://`, `www.`, `localhost` or another host fails it. |
| `http.pages.status` | Every sitemap URL answers 200 without a redirect. |
| `http.pages.title` | Titles are at most 60 characters. |
| `http.pages.description` | Descriptions are 70 to 160 characters. |
| `http.pages.h1` | Exactly one h1 per page. |
| `http.pages.canonical` | Each page's canonical link names exactly its sitemap URL: same scheme, same host and same path (a trailing slash is ignored). A canonical on another host, on `http://` or relative to a preview host fails it, even when the path is right. No page is marked noindex. |
| `http.pages.json-ld` | Every JSON-LD block parses. |
| `http.pages.og-image` | Every page names a preview image (`og:image`). |
| `http.pages.hreflang` | No page carries hreflang alternate links (the site has one language). |
| `http.pages.headings` | Heading levels never skip one (no h2 followed by h4). |
| `http.pages.images-alt` | Every image has an alt attribute (empty is allowed for decoration). |
| `http.pages.email-rewrite` | No page contains a Cloudflare email-protection link. |
| `http.pages.settings-tokens` | No page shows a settings token raw (`{{fee_percent}}` and the like); each is replaced by the value set in the super admin. |
| `http.pages.duplicates` | No two sitemap pages share a title, and no two share a description. |
| `http.links` | Internal links on those pages resolve (after redirects). |
| `http.security-headers` | CSP with frame-ancestors, HSTS, nosniff, X-Frame-Options, Referrer-Policy and Permissions-Policy are sent; X-Powered-By is not. |
| `http.api.unauthenticated` | Every admin, merchant, user and cron handler refuses a request without a session or secret (401/403), and the invoice API one without a key. |
| `http.health` | `/api/health` answers ok. |
| `http.plugin-downloads` | Every plugin download has the manifest's size and SHA-256. |
| `http.woocommerce-plugin-route` | `/api/docs/woocommerce-plugin` serves the plugin's PHP (and says whether it equals the local source). |

The page checks are those of the earlier site audit. Two of its checks are
not made: an internal link that redirects is followed and counts as resolved
if it ends in 200, and pages in the sitemap that no other page links to
(orphans) are not looked for.

## Tests that guard the verifier

- `scripts/verify/tests/*.test.ts` (run by `static.verifier-self-tests`): the
  SQL guard and the savepoint pool; which harness refusals are SKIP and which
  FAIL; the migration replay's allow-list (every current migration of
  `db.ts` passes it, and `DROP`, `ALTER INDEX`, triggers, renames,
  schema-qualified names and the rest are refused, nothing sent); the
  read-only probe; the lock watchdog (a waiting session, the time limit and
  three failed checks each end the transaction, nothing acts after `stop()`);
  the runner's results, exit codes and Ctrl+C handling; the page audit
  (canonical host and scheme, the restored checks); the fallback endpoint
  judgement; secret redaction.
- `tests/route-guards.test.ts`: the audit passes on every route in the tree,
  and catches a missing check, a check after a body read, an ignored result,
  an unlisted public route and a re-exported handler.
- `tests/webhook-signature.test.ts`: the signature against RFC 4231 vectors,
  an independent implementation, every receiver check, and a real HTTP
  delivery to a local endpoint (redirects not followed).
- `tests/plugins.test.ts`: the plugin pair list equals `MAINNET_RAILS`, every
  `plugin.json` is valid, every plugin offers all pairs, `build-plugins
  --check` and the static plugin checks pass, the manifest matches the zips.

## The end-to-end scripts (`npm run e2e:*`)

They share `scripts/e2e/_tx.ts`: one transaction with statement, lock and
idle-in-transaction timeouts, a unique `application_name` and, on PostgreSQL
17 and later, `transaction_timeout`; the same lock watchdog as the database
suite, with a 7-minute limit (when it ends the transaction the script prints
why and exits with code 1); temporary copies of every table they write; the
schema changes a script needs (migrations of `db.ts`) passed as `tempDdl` and
replayed on the copies by the same checked replay; then
`transaction_read_only = on`, proved by a probe write to a live table that
must be refused (25006), so a code change that writes a table the script did
not copy fails at once instead of writing or locking the live row; test users
and stores built from a real row's columns with every personal or secret
field replaced; the savepoint pool above (nothing can commit, schema changes
are refused); RPC pools pinned to public endpoints (Base to the local chain
copy where a script needs it); deferred work drained before ROLLBACK, and
read-backs afterwards in a read-only transaction with short limits. Ctrl+C or
SIGTERM ends the transaction on the server and exits at once. Expected fees
are read from the router contract and the runtime configuration, and expected
offers from the configuration and the store's addresses.
