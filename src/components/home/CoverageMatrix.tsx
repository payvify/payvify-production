import React from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { BASE_EURC_ADDRESS, SOLANA_EURC_MINT, SUPPORTED_NETWORKS } from "@/lib/chain-constants";
import { ALL_RAILS_ON, finalityForLiveCount, getLiveRails, type LiveRails } from "@/lib/commercial/live-rails";
import {
  WRITTEN_SETTINGS_TEXT_VALUES,
  renderSettingsToken,
  type ResolvedSettingsTextValues,
  type SettingsTextNetwork,
} from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import { PausedBadge } from "@/components/commercial/PausedNotice";

const ASSET_PAGES: Record<string, string> = {
  USDC: "/accept/usdc",
  USDT: "/accept/usdt",
  EURC: "/accept/eurc",
  SOL: "/accept/sol",
  BTC: "/accept/btc",
  ETH: "/accept/eth",
  POL: "/accept/pol",
  BNB: "/accept/bnb",
  TRX: "/accept/trx",
  LTC: "/accept/ltc",
  DOGE: "/accept/doge",
};

interface CoverageRow {
  network: string;
  /** The network key of the settings and of the network and coin switches. */
  key: SettingsTextNetwork;
  slug: string;
  assets: string[];
  fee: string;
  /** The default confirmation count and its time; see finalityForLiveCount. */
  final: string;
  networkFee: string;
  address: string;
}

const SPLIT_EVM = "Split on-chain for USDC and USDT; fee balance for the rest";

const ROWS: CoverageRow[] = [
  { network: "Base", key: "base", slug: "base", assets: ["USDC", "USDT", "EURC", "ETH"], fee: SPLIT_EVM, final: "2 blocks, about 4 seconds", networkFee: "Under $0.01", address: "0x address" },
  { network: "Polygon", key: "polygon", slug: "polygon", assets: ["USDC", "USDT", "POL"], fee: SPLIT_EVM, final: "3 blocks, about 6 seconds", networkFee: "About $0.01", address: "0x address" },
  { network: "Arbitrum One", key: "arbitrum", slug: "arbitrum", assets: ["USDC", "USDT", "ETH"], fee: SPLIT_EVM, final: "2 blocks, about a second", networkFee: "About $0.01", address: "0x address" },
  { network: "BNB Smart Chain", key: "bsc", slug: "bnb-chain", assets: ["USDC", "USDT", "BNB"], fee: SPLIT_EVM, final: "3 blocks, a few seconds", networkFee: "About $0.03", address: "0x address" },
  { network: "Solana", key: "solana", slug: "solana", assets: ["USDC", "USDT", "EURC", "SOL"], fee: "Split in one transaction", final: "Confirmed, about a second", networkFee: "Under $0.001", address: "Solana account" },
  { network: "Bitcoin", key: "bitcoin", slug: "bitcoin", assets: ["BTC"], fee: "Fee balance", final: "1 block, about 10 minutes", networkFee: "About $1", address: "bc1q, bc1p, 1 or 3" },
  { network: "Litecoin", key: "litecoin", slug: "litecoin", assets: ["LTC"], fee: "Fee balance", final: "2 blocks, about 5 minutes", networkFee: "About $0.01", address: "ltc1, L or M" },
  { network: "Dogecoin", key: "dogecoin", slug: "dogecoin", assets: ["DOGE"], fee: "Fee balance", final: "6 blocks, about 6 minutes", networkFee: "About $0.01", address: "D, A or 9" },
  { network: "TRON", key: "tron", slug: "tron", assets: ["USDT", "TRX"], fee: "Fee balance", final: "Final block, about a minute", networkFee: "$1 to $4 for USDT; TRX often free", address: "T address" },
];

/** Each row's network key and coins, for tests. */
export const COVERAGE_ROWS: ReadonlyArray<Pick<CoverageRow, "key" | "assets">> = ROWS;

function AssetList({ assets, isPaused }: { assets: string[]; isPaused: (asset: string) => boolean }) {
  return (
    <span className="inline-flex flex-wrap gap-x-2 gap-y-1">
      {assets.map((asset) => {
        const label = ASSET_PAGES[asset] ? (
          <Link href={ASSET_PAGES[asset]} className="font-semibold text-slate-100 hover:text-emerald-300 underline decoration-slate-600 underline-offset-4">
            {asset}
          </Link>
        ) : (
          <span className="font-semibold text-slate-100">
            {asset}
          </span>
        );
        return isPaused(asset) ? (
          <span key={asset} className="inline-flex items-baseline gap-1">
            {label}
            <span className="text-[11px] text-amber-200">(paused)</span>
          </span>
        ) : (
          <React.Fragment key={asset}>{label}</React.Fragment>
        );
      })}
    </span>
  );
}

function short(address: string): string {
  return `${address.slice(0, 8)}...${address.slice(-6)}`;
}

/**
 * "Nine networks, eleven ways to pay": the networks with a coin on and the
 * coins on now (the {{network_count}} and {{coin_count}} settings tokens).
 */
export function coverageHeading(values: ResolvedSettingsTextValues): string {
  const networks = renderSettingsToken("{{network_count,word,cap}}", values);
  const coins = renderSettingsToken("{{coin_count,word}}", values);
  return `${networks} ${values.networkCount === 1 ? "network" : "networks"}, ${coins} ${values.coinCount === 1 ? "way" : "ways"} to pay`;
}

/**
 * Every network, what it accepts and how it settles, plus the token
 * contracts, as the super admin has them now: the counts in the heading, the
 * confirmations each network waits for, and a network or coin switched off
 * shown as paused (its contracts are left out of the list it accepts).
 * Reads the current settings itself; a page that already has them
 * (getSettingsTextValues) can pass them as `values`.
 */
export async function CoverageMatrix({ values, rails }: { values?: ResolvedSettingsTextValues; rails?: LiveRails } = {}) {
  const [settings, live] = await Promise.all([values ?? getSettingsTextValues(), rails ?? getLiveRails()]);
  return <CoverageMatrixView values={settings} rails={live} />;
}

/** The section for given settings; CoverageMatrix reads the current ones. */
export function CoverageMatrixView({
  values = WRITTEN_SETTINGS_TEXT_VALUES,
  rails = ALL_RAILS_ON,
}: {
  values?: ResolvedSettingsTextValues;
  rails?: LiveRails;
}) {
  const evm = Object.values(SUPPORTED_NETWORKS).filter((n) => !n.isTestnet);
  const allContracts: Array<{ network: string; key: string; currency: string; asset: string; address: string; href: string }> = [];
  for (const net of evm) {
    allContracts.push({ network: net.name, key: net.key, currency: "USDC", asset: "USDC", address: net.tokens.USDC.address, href: `${net.explorerUrl}/token/${net.tokens.USDC.address}` });
    allContracts.push({ network: net.name, key: net.key, currency: "USDT", asset: "USDT", address: net.tokens.USDT.address, href: `${net.explorerUrl}/token/${net.tokens.USDT.address}` });
  }
  allContracts.push({ network: "Base Mainnet", key: "base", currency: "EURC", asset: "EURC", address: BASE_EURC_ADDRESS, href: `https://basescan.org/token/${BASE_EURC_ADDRESS}` });
  allContracts.push({ network: "Solana", key: "solana", currency: "USDC", asset: "USDC", address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", href: "https://solscan.io/token/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" });
  allContracts.push({ network: "Solana", key: "solana", currency: "USDT", asset: "USDT", address: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", href: "https://solscan.io/token/Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB" });
  allContracts.push({ network: "Solana", key: "solana", currency: "EURC", asset: "EURC", address: SOLANA_EURC_MINT, href: `https://solscan.io/token/${SOLANA_EURC_MINT}` });
  allContracts.push({ network: "TRON", key: "tron", currency: "USDT", asset: "USDT (TRC-20)", address: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t", href: "https://tronscan.org/#/token20/TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t" });
  // A payment counts only in a token on a pair that is on.
  const contracts = allContracts.filter((c) => rails.pairOn(c.key, c.currency));
  // Every count the table shows is the platform's current one; the times are
  // shown only next to the default counts (finalityForLiveCount).
  const countsAreDefaults = ROWS.every((row) => finalityForLiveCount(row.final, row.key, values) === row.final);

  return (
    <section aria-labelledby="coverage-heading" className="cv-auto scroll-mt-24 space-y-8">
      <div className="max-w-3xl">
        <h2 id="coverage-heading" className="pv-h2">
          {coverageHeading(values)}
        </h2>
        <p className="pv-lead">
          Turn on the networks you want and add a payout address for each. Your customers see only the
          methods you accept, and every one of them pays into an address you control.
        </p>
      </div>

      <div tabIndex={0} role="region" aria-labelledby="coverage-heading" className="table-wrapper">
        <table className="responsive-stack">
          <caption className="sr-only">
            Supported networks, the coins accepted on each, how the fee is collected, when a payment
            counts as paid, the typical network fee and the payout address format.
          </caption>
          <thead>
            <tr>
              <th scope="col">Network</th>
              <th scope="col">Customers pay with</th>
              <th scope="col">How the fee is collected</th>
              <th scope="col">Counted as paid after</th>
              <th scope="col">Typical network fee</th>
              <th scope="col">Your payout address</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => {
              const networkPaused = !rails.networkOn(row.key);
              return (
                <tr key={row.slug}>
                  <th scope="row">
                    <Link href={`/networks/${row.slug}`} className="text-emerald-300 hover:text-emerald-200 hover:underline">
                      {row.network}
                    </Link>
                    {networkPaused && <PausedBadge />}
                  </th>
                  <td data-label="Customers pay with">
                    <AssetList assets={row.assets} isPaused={(asset) => !networkPaused && !rails.pairOn(row.key, asset)} />
                  </td>
                  <td data-label="Fee collected">
                    <span className={row.fee === "Fee balance" ? "text-amber-200" : "text-slate-200"}>{row.fee}</span>
                  </td>
                  <td data-label="Counted as paid">{finalityForLiveCount(row.final, row.key, values)}</td>
                  <td data-label="Network fee">{row.networkFee}</td>
                  <td data-label="Payout address">
                    <span className="pv-literal text-slate-300">{row.address}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-400 max-w-3xl leading-relaxed">
        {countsAreDefaults
          ? "Confirmation counts are the defaults; the platform can require more on any network."
          : "Confirmation counts are the ones the platform requires now; it can change them on any network."}{" "}
        Network fees are paid by your customer to the blockchain, not to Payvify, and change with network load.
        Every payout address is checked for format and checksum before it is saved.
      </p>

      {contracts.length > 0 && (
        <details className="pv-details">
          <summary>Token contracts Payvify accepts ({contracts.length})</summary>
          <p className="text-sm text-slate-400 mt-3 max-w-3xl">
            A payment only counts when it moves one of these exact tokens. Lookalike tokens with the same
            name but a different contract are ignored.
          </p>
          <div tabIndex={0} role="region" aria-label="Token contracts Payvify accepts" className="table-wrapper mt-4">
            <table className="responsive-stack">
              <thead>
                <tr>
                  <th scope="col">Network</th>
                  <th scope="col">Token</th>
                  <th scope="col">Contract or mint</th>
                </tr>
              </thead>
              <tbody>
                {contracts.map((c) => (
                  <tr key={`${c.network}-${c.asset}`}>
                    <th scope="row">{c.network}</th>
                    <td data-label="Token">{c.asset}</td>
                    <td data-label="Contract" className="font-mono text-xs">
                      <a href={c.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-emerald-300 hover:text-emerald-200">
                        <span title={c.address}>{short(c.address)}</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        <span className="sr-only">(opens the block explorer)</span>
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
